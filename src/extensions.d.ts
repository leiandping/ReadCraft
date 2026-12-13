/** Planned module boundary for first-party extensions. No remote plugin loader. */
export type Run = {text: string, bold?: boolean, italic?: boolean}
export type TextBlock = {kind: 'p' | 'heading' | 'item' | 'quote', runs: Run[]}
export type Figure = {kind: 'image', role: 'hero' | 'inline', key: string, src: string, caption?: string, credit?: string, alt?: string}
export type Article = {
  id: string, title: string, author: string, date: string, source: string, url: string,
  section?: string, issue?: string,
  favorite: boolean, created: number, opened: number, blocks: (TextBlock | Figure)[], imageErrors?: string[]
}
export type Layout = {
  font: string, size: number, title: number, leading: number, tracking: number,
  spacing: number, margin: number, indent: number, align: 'left' | 'justify',
  cover: boolean, illustrations: boolean, captions: boolean, credits: boolean,
  author: boolean, date: boolean, source: boolean, journalHeader: boolean,
  pageNumbers: boolean, paragraphNumbers: boolean
}
/** All offsets are UTF-16 indices in the concatenated runs of one text block. */
export type Passage = {articleId: string, blockIndex: number, start: number, end: number, quote: string}
export type Annotation = {anchor: Passage, meaning: string, note?: string}
export type ParallelText = {source: Passage, target: string}
export type Exercise = {question: string, choices: string[], answerIndex: number, explanation: string}

export interface Vocabulary {
  annotate(anchor: Passage, signal: AbortSignal): Promise<Annotation>
  saveWord(entry: Annotation): Promise<void>
  listWords(query?: string): Promise<Annotation[]>
}
export interface ReadingSupport {
  translate(sentence: Passage, signal: AbortSignal): Promise<ParallelText>
  parallel(article: Article, signal: AbortSignal): Promise<ParallelText[]>
  grammar(sentence: Passage, signal: AbortSignal): Promise<Annotation[]>
  guidedReading(anchor: Passage, question: string, signal: AbortSignal): Promise<string>
  cet6(article: Article, signal: AbortSignal): Promise<Exercise[]>
}
export interface SubscriptionSource {
  entries(feedUrl: string, signal: AbortSignal): Promise<Array<{url: string, title: string, date?: string}>>
}
export interface BatchProcessor {
  importArticles(urls: string[], signal: AbortSignal): AsyncIterable<Article | {url: string, error: string}>
  exportArticles(articles: Article[], settings: Layout, signal: AbortSignal): Promise<{file?: string, cancelled?: boolean}>
}
