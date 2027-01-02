/**
 * Static catalog for the Plugins page. Connectors and skills are preview data
 * for now — one file to replace when a real registry / vault scan lands.
 * Connector icons are official brand marks (see BrandIcon); skills use line icons.
 */

export type PluginKind = "connector" | "skill";

export interface PluginCatalogItem {
  id: string;
  name: string;
  kind: PluginKind;
  /** connector: brand id for BrandIcon; skill: key in SKILL_ICONS */
  icon: string;
  description: string;
  author: string;
}

export const PLUGIN_CATALOG: PluginCatalogItem[] = [
  {
    id: "github",
    name: "GitHub",
    kind: "connector",
    icon: "github",
    description: "Read repositories, issues and pull requests — and open new ones — right from a chat.",
    author: "GitHub",
  },
  {
    id: "gmail",
    name: "Gmail",
    kind: "connector",
    icon: "gmail",
    description: "Search and summarise mail, and draft replies without leaving Flowr.",
    author: "Google",
  },
  {
    id: "google-calendar",
    name: "Google Calendar",
    kind: "connector",
    icon: "googlecalendar",
    description: "See what's next and create events from a note or a chat.",
    author: "Google",
  },
  {
    id: "slack",
    name: "Slack",
    kind: "connector",
    icon: "slack",
    description: "Search channels and send messages to your team.",
    author: "Slack",
  },
  {
    id: "telegram",
    name: "Telegram",
    kind: "connector",
    icon: "telegram",
    description: "Chat with Flowr and capture notes from your phone through Telegram.",
    author: "Telegram",
  },
  {
    id: "cloudflare",
    name: "Cloudflare",
    kind: "connector",
    icon: "cloudflare",
    description: "Share pages as public links on Cloudflare Pages — and more Cloudflare features as they arrive.",
    author: "Cloudflare",
  },
  {
    id: "notion",
    name: "Notion",
    kind: "connector",
    icon: "notion",
    description: "Import Notion pages and keep the ones you choose in sync with your vault.",
    author: "Notion",
  },
  {
    id: "web-research",
    name: "Web research",
    kind: "skill",
    icon: "globe",
    description: "Search the web, read pages and bring back answers with sources.",
    author: "Flowr",
  },
  {
    id: "daily-brief",
    name: "Daily brief",
    kind: "skill",
    icon: "sun",
    description: "A short morning summary of your tasks, upcoming dates and notes that need you.",
    author: "Flowr",
  },
  {
    id: "meeting-notes",
    name: "Meeting notes",
    kind: "skill",
    icon: "notes",
    description: "Turn a transcript or rough notes into decisions, owners and tasks.",
    author: "Flowr",
  },
  {
    id: "note-linker",
    name: "Note linker",
    kind: "skill",
    icon: "link",
    description: "Find related notes in your vault as you write and suggest links between them.",
    author: "Flowr",
  },
];
