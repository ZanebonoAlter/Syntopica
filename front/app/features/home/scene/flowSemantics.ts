import type { StationId } from './stations'

type Entity = 'feed' | 'article' | 'tag' | 'embedding' | 'clue' | 'report' | 'reader' | 'candidate-feed'
type Carrier = 'sea' | 'road' | 'pipe' | 'rope' | 'path' | 'air'
type FlowSignal = 'ingest' | 'tag' | 'embedding'

export interface FlowSegment {
  id: 'harbor' | 'port-road' | 'trunk-tag' | 'furnace-feed' | 'trunk-embedding'
    | 'board-cable' | 'report-cable' | 'paper' | 'reflux' | 'reader-path' | 'search-branch'
  from: StationId
  to: StationId
  carrier: Carrier
  entity: Entity | readonly ['tag', 'embedding']
  driver: FlowSignal | null
  loadFrom?: FlowSignal
}

export const FLOWS: readonly FlowSegment[] = [
  { id: 'harbor', from: 1, to: 2, carrier: 'sea', entity: 'feed', driver: 'ingest', loadFrom: 'ingest' },
  { id: 'port-road', from: 2, to: 3, carrier: 'road', entity: 'article', driver: 'tag', loadFrom: 'tag' },
  { id: 'trunk-tag', from: 3, to: 4, carrier: 'pipe', entity: 'tag', driver: 'tag', loadFrom: 'tag' },
  { id: 'furnace-feed', from: 4, to: 4, carrier: 'pipe', entity: 'tag', driver: 'tag', loadFrom: 'tag' },
  { id: 'trunk-embedding', from: 4, to: 5, carrier: 'pipe', entity: 'embedding', driver: 'embedding', loadFrom: 'embedding' },
  { id: 'board-cable', from: 5, to: 7, carrier: 'rope', entity: 'clue', driver: null },
  { id: 'report-cable', from: 7, to: 8, carrier: 'rope', entity: 'report', driver: null },
  { id: 'paper', from: 8, to: 10, carrier: 'road', entity: 'report', driver: null },
  { id: 'reflux', from: 9, to: 1, carrier: 'road', entity: 'candidate-feed', driver: null },
  { id: 'reader-path', from: 10, to: 9, carrier: 'path', entity: 'reader', driver: null },
  { id: 'search-branch', from: 5, to: 6, carrier: 'air', entity: ['tag', 'embedding'], driver: null },
]
