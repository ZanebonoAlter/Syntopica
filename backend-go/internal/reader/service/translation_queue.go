package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sync"
	"time"

	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/analysispause"
	"syntopica-backend/internal/platform/logging"
	"syntopica-backend/internal/platform/ws"
	"syntopica-backend/internal/reader/repository"
)

const (
	translationPollInterval = time.Second
	translationLease        = 10 * time.Minute
	translationStopGrace    = 10 * time.Second
	translationCleanupTime  = time.Second
)

type translationRun struct {
	stop     chan struct{}
	done     chan struct{}
	stopOnce sync.Once
}

// TranslationQueue runs one job at a time, including all of its model calls.
type TranslationQueue struct {
	mu  sync.Mutex
	run *translationRun
}

var translationQueue TranslationQueue

func GetTranslationQueue() *TranslationQueue { return &translationQueue }
func StartTranslationQueue() error           { return GetTranslationQueue().Start() }
func StopTranslationQueue()                  { GetTranslationQueue().Stop() }

func (q *TranslationQueue) Start() error {
	q.mu.Lock()
	defer q.mu.Unlock()
	if q.run != nil {
		return errors.New("translation queue already started")
	}
	run := &translationRun{stop: make(chan struct{}), done: make(chan struct{})}
	q.run = run
	go q.worker(run)
	return nil
}

// Stop stops new leases and drains just the in-flight job. Cancel with time
// left to return its lease; even an unresponsive provider can't block Stop.
func (q *TranslationQueue) Stop() {
	q.mu.Lock()
	run := q.run
	q.mu.Unlock()
	if run == nil {
		return
	}
	run.stopOnce.Do(func() { close(run.stop) })
	select {
	case <-run.done:
	case <-time.After(translationStopGrace):
		logging.Warnf("[Translation] worker did not stop within %s; lease will recover on startup", translationStopGrace)
	}
}

func (q *TranslationQueue) worker(run *translationRun) {
	defer func() {
		q.mu.Lock()
		q.run = nil
		close(run.done)
		q.mu.Unlock()
	}()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go func() {
		select {
		case <-ctx.Done():
			return
		case <-run.stop:
		}
		select {
		case <-ctx.Done():
		case <-time.After(translationStopGrace - translationCleanupTime):
			cancel()
		}
	}()

	db, err := tryStartTranslationQueue(ctx)
	if err != nil {
		logging.Warnf("[Translation] initial start failed, retrying in background: %v", err)
		db = retryStartTranslationQueue(ctx, run.stop)
		if db == nil {
			return
		}
	}
	translator := NewArticleTranslationService(db)
	ticker := time.NewTicker(translationPollInterval)
	defer ticker.Stop()
	for {
		select {
		case <-run.stop:
			return
		case <-ticker.C:
			pollTranslationQueue(ctx, db, translator, run.stop, defaultTranslationGate)
		}
	}
}

func tryStartTranslationQueue(ctx context.Context) (*gorm.DB, error) {
	if repository.Repo == nil || repository.Repo.DB() == nil {
		return nil, gorm.ErrInvalidDB
	}
	db := repository.Repo.DB()
	raw, err := db.DB()
	if err != nil {
		return nil, err
	}
	ping, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	return db, raw.PingContext(ping)
}

func retryStartTranslationQueue(ctx context.Context, stop <-chan struct{}) *gorm.DB {
	const attempts = 10
	for attempt := 1; attempt <= attempts; attempt++ {
		select {
		case <-stop:
			return nil
		case <-time.After(30 * time.Second):
		}
		db, err := tryStartTranslationQueue(ctx)
		if err == nil {
			return db
		}
		logging.Warnf("[Translation] start retry %d/%d failed: %v", attempt, attempts, err)
	}
	return nil
}

func translationQueueStopping(stop <-chan struct{}) bool {
	select {
	case <-stop:
		return true
	default:
		return false
	}
}

// translationGate is the worker's lease gate. It is a parameter rather than a
// direct call so the pause / yield decisions can be tested without depending on
// the process-wide AI health probe.
type translationGate struct {
	paused    func() bool
	tagJobDue func(db *gorm.DB) (bool, error)
}

var defaultTranslationGate = translationGate{
	paused:    analysispause.IsPaused,
	tagJobDue: repository.HasRunnableTagJob,
}

func pollTranslationQueue(ctx context.Context, db *gorm.DB, translator *ArticleTranslationService, stop <-chan struct{}, gate translationGate) {
	if translationQueueStopping(stop) || gate.paused() {
		return
	}
	db = db.WithContext(ctx)
	runnable, err := gate.tagJobDue(db)
	if err != nil {
		logging.Warnf("[Translation] check tag queue: %v", err)
		return
	}
	if runnable || translationQueueStopping(stop) {
		return
	}
	jobs, exhausted, err := repository.ClaimTranslationJobs(db, 1, translationLease)
	if err != nil {
		logging.Warnf("[Translation] claim: %v", err)
		return
	}
	for _, job := range exhausted {
		translationEvents(ws.TranslationFailedMessage{Type: "translation_failed", ArticleID: job.ArticleID, JobID: job.ID, Error: job.LastError})
	}
	for _, job := range jobs {
		if translationQueueStopping(stop) {
			releaseTranslationJob(ctx, db, job, 0)
			return
		}
		processTranslationJob(ctx, db, translator, job)
	}
}

func processTranslationJob(ctx context.Context, db *gorm.DB, translator *ArticleTranslationService, job models.TranslationJob) {
	err := func() (err error) {
		defer func() {
			if p := recover(); p != nil {
				err = fmt.Errorf("翻译任务异常：%v", p)
			}
		}()
		return translator.Translate(ctx, &job)
	}()
	switch {
	case err == nil:
		translationEvents(ws.TranslationCompletedMessage{Type: "translation_completed", ArticleID: job.ArticleID, JobID: job.ID})
	case errors.Is(err, repository.ErrTranslationLeaseLost), errors.Is(err, gorm.ErrRecordNotFound):
		// Another lease owns the job, or the article was deleted with its jobs.
	case ctx.Err() != nil, errors.Is(err, repository.ErrTranslationSourceChanged):
		releaseTranslationJob(ctx, db, job, 0)
	case errors.Is(err, errTranslationAwaitCrawl):
		releaseTranslationJob(ctx, db, job, time.Minute)
	default:
		logging.Warnf("[Translation] job %d, article %d, attempt %d: %v", job.ID, job.ArticleID, job.AttemptCount, err)
		var rejection *rejectedTranslation
		final, markErr := repository.MarkTranslationJobFailed(db, job, err.Error(), translationFailureBackoff(job.AttemptCount), !errors.As(err, &rejection))
		switch {
		case errors.Is(markErr, repository.ErrTranslationSourceChanged):
			releaseTranslationJob(ctx, db, job, 0)
		case errors.Is(markErr, repository.ErrTranslationLeaseLost):
		case markErr != nil:
			logging.Warnf("[Translation] record failure for job %d: %v", job.ID, markErr)
		case final:
			translationEvents(ws.TranslationFailedMessage{Type: "translation_failed", ArticleID: job.ArticleID, JobID: job.ID, Error: err.Error()})
		}
	}
}

func releaseTranslationJob(ctx context.Context, db *gorm.DB, job models.TranslationJob, delay time.Duration) {
	cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), translationCleanupTime)
	defer cancel()
	if err := repository.ReleaseTranslationJob(db.WithContext(cleanup), job, delay); err != nil {
		logging.Warnf("[Translation] release job %d: %v", job.ID, err)
	}
}

func translationFailureBackoff(attempt int) time.Duration {
	return min(time.Duration(1<<max(0, min(attempt-1, 5)))*time.Minute, 30*time.Minute)
}

func broadcastTranslation(message any) {
	data, err := json.Marshal(message)
	if err != nil {
		logging.Warnf("[Translation] marshal WS event: %v", err)
		return
	}
	ws.GetHub().BroadcastRaw(data)
}

// translationEvents is the WS sink; tests swap it to observe events without a
// websocket client.
var translationEvents = broadcastTranslation
