export type ArticleContentSource = 'firecrawl' | 'original' | 'translation'

interface ArticleContentInput {
  firecrawlContent?: string
  content?: string
  translatedContent?: string | null
}

export interface ArticleContentSources {
  available: ArticleContentSource[]
  defaultSource: ArticleContentSource | null
  firecrawlContent: string
  originalContent: string
  translationContent: string
}

function cleanContent(content?: string | null): string {
  return content?.trim() || ''
}

export function getArticleContentSources(input: ArticleContentInput): ArticleContentSources {
  const firecrawlContent = cleanContent(input.firecrawlContent)
  const originalContent = cleanContent(input.content)
  const translationContent = cleanContent(input.translatedContent)

  const available: ArticleContentSource[] = []

  if (firecrawlContent) {
    available.push('firecrawl')
  }

  if (originalContent) {
    available.push('original')
  }

  if (translationContent) {
    available.push('translation')
  }

  return {
    available,
    defaultSource: translationContent ? 'translation' : (available[0] ?? null),
    firecrawlContent,
    originalContent,
    translationContent,
  }
}

export function resolveArticleContentBySource(
  sources: ArticleContentSources,
  selectedSource?: ArticleContentSource,
): string {
  const source = selectedSource && sources.available.includes(selectedSource)
    ? selectedSource
    : sources.defaultSource

  if (source === 'original') {
    return sources.originalContent || sources.firecrawlContent
  }

  if (source === 'firecrawl') {
    return sources.firecrawlContent || sources.originalContent
  }

  if (source === 'translation') {
    return sources.translationContent
  }

  return ''
}
