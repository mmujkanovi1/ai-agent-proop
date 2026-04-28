import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

// ── Tool type ────────────────────────────────────────────────────────────────

export type Tool = {
  definition: {
    type: "function";
    function: {
      name: string;
      description: string;
      parameters: Record<string, unknown>;
    };
  };
  call: (input: Record<string, string>) => Promise<string> | string;
};

// ── 1. Read file ─────────────────────────────────────────────────────────────

const readFileTool: Tool = {
  definition: {
    type: "function",
    function: {
      name: "read_file",
      description:
        "Reads the contents of a file at the given path. " +
        "Use this when you need to inspect a file.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Path to the file to read",
          },
        },
        required: ["path"],
      },
    },
  },
  async call(input) {
    const filePath = input.path;
    if (!fs.existsSync(filePath)) {
      return `Error: file not found — ${filePath}`;
    }
    try {
      const content = fs.readFileSync(filePath, "utf-8");
      return content;
    } catch (e: any) {
      return `Error reading file: ${e.message}`;
    }
  },
};

// ── 2. List files ────────────────────────────────────────────────────────────

const listFilesTool: Tool = {
  definition: {
    type: "function",
    function: {
      name: "list_files",
      description:
        "Lists files and directories at the given path. " +
        "Use this to explore the project structure.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description:
              "Directory path to list (default: current directory '.')",
          },
        },
        required: [],
      },
    },
  },
  call(input) {
    const dirPath = input.path || ".";
    if (!fs.existsSync(dirPath)) {
      return `Error: directory not found — ${dirPath}`;
    }
    try {
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      const lines = entries.map((e) => {
        const prefix = e.isDirectory() ? "📁 " : "📄 ";
        return prefix + e.name;
      });
      return lines.join("\n") || "(empty directory)";
    } catch (e: any) {
      return `Error listing files: ${e.message}`;
    }
  },
};

// ── 3. Write file ────────────────────────────────────────────────────────────

const writeFileTool: Tool = {
  definition: {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Creates a new file or overwrites an existing one with the given content. " +
        "Use this to create or fully replace files.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Path of the file to create/overwrite",
          },
          content: {
            type: "string",
            description: "Content to write into the file",
          },
        },
        required: ["path", "content"],
      },
    },
  },
  call(input) {
    try {
      // Create parent directories if they do not exist
      const dir = path.dirname(input.path);
      if (dir && dir !== ".") {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(input.path, input.content, "utf-8");
      return `✅ File successfully written: ${input.path}`;
    } catch (e: any) {
      return `Error writing file: ${e.message}`;
    }
  },
};

// ── 4. Edit file (find & replace) ────────────────────────────────────────────

const editFileTool: Tool = {
  definition: {
    type: "function",
    function: {
      name: "edit_file",
      description:
        "Finds and replaces specific text in a file. " +
        "Use this for precise edits instead of rewriting the entire file. " +
        "old_text must EXACTLY match the content in the file.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Path of the file to edit",
          },
          old_text: {
            type: "string",
            description:
              "Exact text to replace (must match exactly)",
          },
          new_text: {
            type: "string",
            description: "New text that replaces old_text",
          },
        },
        required: ["path", "old_text", "new_text"],
      },
    },
  },
  call(input) {
    if (!fs.existsSync(input.path)) {
      return `Error: file not found — ${input.path}`;
    }
    try {
      const content = fs.readFileSync(input.path, "utf-8");
      if (!content.includes(input.old_text)) {
        return `Error: text not found in file. Make sure it matches exactly.`;
      }
      const updated = content.replace(input.old_text, input.new_text);
      fs.writeFileSync(input.path, updated, "utf-8");
      return `✅ File successfully edited: ${input.path}`;
    } catch (e: any) {
      return `Error editing file: ${e.message}`;
    }
  },
};

// ── 5. Bash command ──────────────────────────────────────────────────────────

const bashTool: Tool = {
  definition: {
    type: "function",
    function: {
      name: "bash",
      description:
        "Executes a shell command and returns the output. " +
        "Use for git operations, running tests, installing packages, " +
        "compiling code, and other system operations. " +
        "Timeout is 30 seconds.",
      parameters: {
        type: "object",
        properties: {
          command: {
            type: "string",
            description: "Shell command to execute",
          },
        },
        required: ["command"],
      },
    },
  },
  call(input) {
    try {
      const output = execSync(input.command, {
        timeout: 30_000,
        encoding: "utf-8",
        stdio: ["pipe", "pipe", "pipe"],
      });
      return output || "(command finished with no output)";
    } catch (e: any) {
      if (e.code === "ETIMEDOUT") {
        return `Error: command timed out after 30 seconds`;
      }
      // Return stderr + stdout even in case of error
      const stderr = e.stderr ? e.stderr.toString() : "";
      const stdout = e.stdout ? e.stdout.toString() : "";
      return `Error (exit code ${e.status}):\n${
        stderr || stdout || e.message
      }`;
    }
  },
};

// ── Export all tools ─────────────────────────────────────────────────────────

export const tools: Tool[] = [
  readFileTool,
  listFilesTool,
  writeFileTool,
  editFileTool,
  bashTool,
];

export function findTool(name: string): Tool | undefined {
  return tools.find((t) => t.definition.function.name === name);
}