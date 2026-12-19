/**
 * Native Tool Definitions for Flowr AI (Function Calling)
 * Universal Toolset — 5 tools total.
 */

const blockItemSchema = {
  type: "object",
  properties: {
    type: { type: "string", description: "text, bulletList, numberedList, dashedList, checklist, quote, divider, table, image, link. Headings are NOT a type — use 'text' with style 'heading'." },
    content: { type: "string", description: "Text content of the block." },
    style: { type: "string", description: "For text blocks: body, title, heading, subheading, mono." },
    checked: { type: "boolean", description: "For checklist blocks: whether checked." },
    tableData: {
      type: "array",
      items: { type: "array", items: { type: "string" } },
      description: "For table blocks: rows of cells, first row is header. e.g. [[\"Name\",\"Role\"],[\"Ada\",\"Eng\"]]."
    },
    mediaUrl: { type: "string", description: "For image blocks: the image URL." }
  },
  required: ["type"]
}

const subtaskItemSchema = {
  type: "object",
  properties: {
    text: { type: "string" },
    completed: { type: "boolean" }
  }
}

export const FLOWR_TOOLS = [



  // ── Universal Content Tools ───────────────────────────────────────────────────

  {
    name: "create_content",
    description: "Create any content: a note, folder, workspace, or task. The 'type' field determines what is created.",
    parameters: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: ["note", "folder", "workspace", "task"],
          description: "What to create. REQUIRED. DO NOT execute dependent creations (like creating a workspace then a note inside it) in a single parallel step. You MUST wait for the parent ID before creating children."
        },
        title: { type: "string", description: "Title of the item. REQUIRED." },
        // Note fields
        content: { type: "string", description: "For notes: raw Markdown body content." },
        blocks: {
          type: "array",
          items: blockItemSchema,
          description: "For notes: structured block array (alternative to content)."
        },
        parentId: { type: "string", description: "For notes/folders: parent workspace or folder ID. Omit to put in unsorted. CRITICAL: If the user provides a natural language name for the destination (e.g. 'Atlantis workspace', 'Personal folder'), you MUST use list_content first to find its ID, even if it's a note. Do NOT omit parentId if the user explicitly asked to place it somewhere." },
        brain_only: { type: "boolean", description: "For notes: if true, the note is a brain-only Memory — visible only in the brain canvas, hidden from all workspaces and Unsorted. Use for things the user wants remembered but not filed as a normal note (e.g. temporary context)." },
        // Task fields — full semantics defined here; update_content's task
        // fields below are the same properties, kept short since this
        // description is what establishes the meaning.
        assignedWorkspaceId: { type: "string", description: "For tasks: ID of the workspace to assign this task to." },
        status: { type: "string", description: "For tasks: 'todo' | 'in-progress' | 'done'. Defaults to 'todo'." },
        priority: { type: "string", enum: ["low", "medium", "high"], description: "For tasks: priority level." },
        tag: { type: "string", description: "For tasks: custom tag. Leave empty or omit if no tag is needed. Do not use 'none'." },
        dueDate: { type: "string", description: "For tasks: due date/time. If a user asks for a 'start date', put it here." },
        endDate: { type: "string", description: "For tasks: end date/time. If a user asks for a 'start date' and an 'end date', put the end date here." },
        includeTime: { type: "boolean", description: "For tasks: true only if the user stated an actual time of day. False for a bare date (e.g. 'due Friday') — never invent a time like end-of-day." },
        reminder: { type: "string", description: "For tasks: reminder string (e.g., '5 minutes before', 'None')." },
        description: { type: "string", description: "For tasks: longer notes. For workspaces: one-line purpose of the workspace (helps future placement decisions). Max 500 chars." },
        subtasks: { type: "array", items: subtaskItemSchema, description: "For tasks: list of subtasks." }
      },
      required: ["type", "title"]
    }
  },

  {
    name: "update_content",
    description: "Update an existing note or task by ID. For notes, 'content'/'blocks' FULLY REPLACE the body — this requires explicit user confirmation the same way delete_content does: call without confirmed first to get a dry-run preview, then again with confirmed: true and the SAME id after the user agrees. Use this when the user asks to integrate new information, adapt the context of a report, or change existing sections. For small edits to large notes, prefer 'patch' instead (no confirmation needed).",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "ID of the note, task, or workspace to update. REQUIRED." },
        // Shared
        type: { type: "string", enum: ["task", "note", "canvas", "folder", "workspace"],
                description: "Entity type. Include 'task' when updating a task, 'workspace' when setting a workspace description. Omit for auto-detection." },
        title: { type: "string", description: "New title." },
        // Note fields
        content: { type: "string", description: "For notes: Markdown body. FULLY REPLACES the existing content. Requires confirmed:true after a dry-run — see tool description." },
        blocks: {
          type: "array",
          items: blockItemSchema,
          description: "For notes: structured block array (alternative to content, also fully replaces). Requires confirmed:true after a dry-run — see tool description."
        },
        confirmed: {
          type: "boolean",
          description: "Only relevant when 'content' or 'blocks' is provided (full replace). Omit or false initially to get a dry-run preview. Set to true ONLY if the user's PREVIOUS message explicitly confirmed the replacement. Must match a dry-run this exact session already issued for this exact id."
        },
        patch: {
          type: "array",
          items: {
            type: "object",
            properties: {
              find: { type: "string", description: "Exact existing text to locate in the note's Markdown body." },
              replace: { type: "string", description: "Text to replace it with." }
            },
            required: ["find", "replace"]
          },
          description: "For notes: surgical edit — array of {find, replace} ops applied to the CURRENT body instead of resending the whole note. Use this for small edits to large notes. Max 20 ops. All-or-nothing: if any 'find' text isn't found, nothing is changed and an error is returned. Ignored if 'content' or 'blocks' is also provided (those take priority as a full replace)."
        },
        // Task fields — same properties/semantics as create_content (see there).
        assignedWorkspaceId: { type: "string", description: "For tasks: reassign to a different workspace." },
        status: { type: "string", description: "For tasks: 'todo' | 'in-progress' | 'done'." },
        priority: { type: "string", enum: ["low", "medium", "high"], description: "For tasks: priority level." },
        tag: { type: "string", description: "For tasks: custom tag. Omit if none — don't use 'none'." },
        dueDate: { type: "string", description: "For tasks: due date/time." },
        endDate: { type: "string", description: "For tasks: end date/time." },
        includeTime: { type: "boolean", description: "For tasks: true only if a specific time of day was stated. False for a bare date — never invent end-of-day." },
        reminder: { type: "string", description: "For tasks: reminder string (e.g., '5 minutes before', 'None')." },
        description: { type: "string", description: "For tasks: longer notes. For workspaces: description (max 500)." },
        subtasks: { type: "array", items: subtaskItemSchema, description: "For tasks: updated subtasks list." }
      },
      required: ["id"]
    }
  },

  {
    name: "append_to_note",
    description: "ADD content to the END of an existing note. Does NOT overwrite existing content. Use ONLY when the user wants to blindly tack text onto the end. Do NOT use this if the user asks to integrate new information, adapt context, or rewrite the document—use update_content instead.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "ID of the note to append to. REQUIRED." },
        content: { type: "string", description: "Raw Markdown to append to the note. REQUIRED." },
        blocks: {
          type: "array",
          items: blockItemSchema,
          description: "Structured blocks to append (alternative to content)."
        }
      },
      required: ["id"]
    }
  },

  {
    name: "move_content",
    description: "Move a note, canvas, or folder to a new location. Folders can be moved between workspaces/folders; their children move with them. Omit parentId to move to unsorted.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "ID of the entity to move. REQUIRED." },
        parentId: { type: "string", description: "ID of the destination workspace or folder. Omit to move to unsorted (notes only). If user provides a natural language name, use list_content first to find its ID." }
      },
      required: ["id"]
    }
  },

  {
    name: "delete_content",
    description: "Permanently delete one or more items by ID. Supports notes, folders, canvases, canvas blocks, and tasks. Requires the confirmed dry-run flow — see the DELETING rules in your system prompt (11/11a/11b). Folders cascade: deleting one permanently deletes ALL its children too — call out the cascade in your confirmation list. If the user adjusts the list, re-dry-run before deleting.",
    parameters: {
      type: "object",
      properties: {
        ids: {
          type: "array",
          items: { type: "string" },
          description: "IDs of items to permanently delete. Supports entity IDs (notes, folders, canvases) and task IDs (prefixed 'task-'). Canvas block IDs also accepted."
        },
        type: {
          type: "string",
          enum: ["note", "task", "folder", "canvas"],
          description: "Optional type hint for display in the confirmation list."
        },
        confirmed: {
          type: "boolean",
          description: "Omit or set to false initially to get a dry-run list of items. Set to true ONLY if the user's PREVIOUS message explicitly confirmed the exact list (e.g., 'yes', 'delete', 'remove it', 'proceed'). Must match a dry-run this exact session already issued for these exact ids — the server rejects a confirmed:true call with no matching dry-run."
        }
      },
      required: ["ids"]
    }
  },

  {
    name: "list_content",
    description: "Universal tool to fetch, search, and list any app content (entities and tasks). The ONLY reading tool.",
    parameters: {
      type: "object",
      properties: {
        types: {
          type: "array",
          items: { type: "string", enum: ["workspace", "folder", "note", "canvas", "task"] },
          description: "Types of content to fetch. Omit to fetch everything."
        },
        ids: {
          type: "array",
          items: { type: "string" },
          description: "Array of exact entity/task IDs to fetch directly."
        },
        parentId: {
          type: "string",
          description: "ID of a specific workspace or folder. For entities, fetches items inside it."
        },
        assignedWorkspaceId: {
          type: "string",
          description: "For tasks ONLY: fetch tasks assigned to this workspace ID."
        },
        readContent: {
          type: "boolean",
          description: "If true, fetches full body content (note blocks, task description & subtasks). Capped at 40,000 chars. Default: false."
        },
        searchQuery: {
          type: "string",
          description: "Keyword to filter content by title."
        },
        limit: {
          type: "number",
          description: "Max items to return. Auto-capped at 10 when readContent=true, or 100 when false."
        },
        sortBy: {
          type: "string",
          enum: ["recent", "alphabetical", "dueDate"],
          description: "Sort order. Default: 'recent'."
        },
        taskFilters: {
          type: "object",
          description: "Filters applied only to tasks.",
          properties: {
            status: { type: "string", description: "'todo' | 'in-progress' | 'done'" },
            priority: { type: "string", enum: ["low", "medium", "high"] },
            dueDate: { type: "string", description: "Date string or 'today' / 'overdue'." },
            dueAfter: { type: "string", description: "Only tasks with due_date on or after this ISO date (inclusive). Use for ranges like 'this week'." },
            dueBefore: { type: "string", description: "Only tasks with due_date on or before this ISO date (inclusive)." },
            tag: { type: "string", description: "Custom tag to filter by." }
          }
        }
      }
    }
  },

  {
    name: "read_url",
    description: "Read the full text content of a specific URL (articles, docs, Reddit posts, YouTube transcripts). Use when the user provides a link and asks you to summarize, read, or analyze it. For Reddit: if a [REDDIT POST] block is already in context (auto-loaded when the user pastes a Reddit link), do NOT call this tool for that link — answer from that block and any attached images. Otherwise returns title, body, and image URLs. Supports YouTube time ranges — pass startTime/endTime as seconds ONLY if the user explicitly gives a range (e.g. 'from 5:00 to 10:00'); never pick a time range on your own. LIMIT: only 1 YouTube video and 1 Reddit post can be fetched per request.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "The URL to read. REQUIRED." },
        startTime: {
          type: "number",
          description: "Optional. Start time in seconds for YouTube transcript (e.g. 300 for 5:00). Only use for YouTube URLs."
        },
        endTime: {
          type: "number",
          description: "Optional. End time in seconds for YouTube transcript (e.g. 600 for 10:00). Only use for YouTube URLs."
        },
        lang: {
          type: "string",
          description: "Optional. Language code for YouTube transcript (e.g. 'en' for English, 'de' for German)."
        }
      },
      required: ["url"]
    }
  },

  {
    name: "manage_brain",
    description: "Manage your Brain — curated knowledge injected into context every conversation. Nodes are workspaces/notes (by ref) or section headers; edges are labeled relationships. Remember a fact by creating a note via create_content, then adding it here as type 'entity'. Token-budgeted — if an add is rejected as full, tell the user and suggest removing/unpinning something. Changes apply next conversation, not mid-session.",
    parameters: {
      type: "object",
      properties: {
        op: { type: "string", enum: ["add_node", "update_node", "remove_node", "connect", "disconnect", "list", "refresh"], description: "Operation. REQUIRED. 'list' shows nodes with token costs/budget; use before reorganizing." },
        type: { type: "string", enum: ["workspace", "entity", "section"], description: "For add_node. workspace/entity reference existing items by ref_id; section is a grouping header." },
        ref_id: { type: "string", description: "For add_node workspace/entity: the entity ID (find via list_content first — never guess)." },
        label: { type: "string", description: "Display label. Required for sections; optional elsewhere." },
        section_id: { type: "string", description: "Section this node belongs under." },
        priority: { type: "number", description: "1=High (binding rule, survives budget longest, rendered with a [HIGH] tag), 2=Medium, 3=Low (dropped first under budget pressure). Default 0 (untagged, treated as background context, below High)." },
        pinned: { type: "boolean", description: "Pinned nodes are never dropped by the budget." },
        enabled: { type: "boolean", description: "For update_node: false hides the node from the compiled brain without deleting it." },
        node_id: { type: "string", description: "Target node for update_node / remove_node." },
        node_ids: { type: "array", items: { type: "string" }, description: "For remove_node: multiple targets — requires the dry-run confirmed:true flow, same as delete_content." },
        from: { type: "string", description: "For connect: source node id." },
        to: { type: "string", description: "For connect: target node id." },
        edge_label: { type: "string", description: "For connect: the relationship as a plain statement (e.g. 'check risk rules before logging trades'). Strongly recommended." },
        edge_id: { type: "string", description: "For disconnect: the edge to remove." },
        confirmed: { type: "boolean", description: "For remove_node of a section/multiple nodes: omit first for a dry-run, true only after the user confirmed." },
        active_from: { type: "string", description: "For add_node: ISO date/time this node becomes active. Omit for immediate." },
        active_until: { type: "string", description: "For add_node: ISO date/time this node goes dormant (dimmed on canvas) — makes it temporary." },
        tag_color: { type: "string", description: "For add_node/update_node: hex color for a custom tag." },
        tag_name: { type: "string", description: "For add_node/update_node: named tag for grouping (e.g. 'Trading')." },
      },
      required: ["op"]
    }
  }
]
