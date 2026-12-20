declare module 'turndown' {
  export interface TurndownOptions {
    headingStyle?: 'setext' | 'atx'
    hr?: string
    bulletListMarker?: '-' | '+' | '*'
    codeBlockStyle?: 'indented' | 'fenced'
    fence?: string
    emDelimiter?: '_' | '*'
    strongDelimiter?: '**' | '__'
    linkStyle?: 'inlined' | 'referenced'
    linkReferenceStyle?: 'full' | 'collapsed' | 'shortcut'
    br?: string
    blankReplacement?: (content: string, node: unknown) => string
    keepReplacement?: (content: string, node: unknown) => string
    defaultReplacement?: (content: string, node: unknown) => string
  }

  export default class TurndownService {
    constructor(options?: TurndownOptions)
    options: TurndownOptions
    addRule(key: string, rule: Record<string, unknown>): this
    keep(filter: string | string[] | ((node: unknown) => boolean)): this
    remove(filter: string | string[] | ((node: unknown) => boolean)): this
    use(plugin: (service: TurndownService) => void): this
    turndown(input: string | unknown): string
    escape(str: string): string
  }
}
