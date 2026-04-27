import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

// ── Tool tip ──────────────────────────────────────────────────────────────────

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

// ── 1. Čitanje fajla ──────────────────────────────────────────────────────────

const readFileTool: Tool = {
  definition: {
    type: "function",
    function: {
      name: "read_file",
      description:
        "Čita sadržaj fajla na zadanoj putanji. " +
        "Koristi kada trebaš vidjeti šta se nalazi u fajlu.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Putanja do fajla koji treba pročitati",
          },
        },
        required: ["path"],
      },
    },
  },
  async call(input) {
    const filePath = input.path;
    if (!fs.existsSync(filePath)) {
      return `Greška: fajl nije pronađen — ${filePath}`;
    }
    try {
      const content = fs.readFileSync(filePath, "utf-8");
      return content;
    } catch (e: any) {
      return `Greška pri čitanju fajla: ${e.message}`;
    }
  },
};

// ── 2. Listanje fajlova ───────────────────────────────────────────────────────

const listFilesTool: Tool = {
  definition: {
    type: "function",
    function: {
      name: "list_files",
      description:
        "Lista fajlove i direktorije na zadanoj putanji. " +
        "Koristi za istraživanje strukture projekta.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Putanja direktorija koji treba listati (default: trenutni direktorij '.')",
          },
        },
        required: [],
      },
    },
  },
  call(input) {
    const dirPath = input.path || ".";
    if (!fs.existsSync(dirPath)) {
      return `Greška: direktorij nije pronađen — ${dirPath}`;
    }
    try {
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      const lines = entries.map((e) => {
        const prefix = e.isDirectory() ? "📁 " : "📄 ";
        return prefix + e.name;
      });
      return lines.join("\n") || "(prazan direktorij)";
    } catch (e: any) {
      return `Greška pri listanju: ${e.message}`;
    }
  },
};

// ── 3. Pisanje fajla ─────────────────────────────────────────────────────────

const writeFileTool: Tool = {
  definition: {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Kreira novi fajl ili prepisuje postojeći sa zadanim sadržajem. " +
        "Koristi za kreiranje ili potpuno zamjenu fajlova.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Putanja fajla koji treba kreirati/prepisati",
          },
          content: {
            type: "string",
            description: "Sadržaj koji treba zapisati u fajl",
          },
        },
        required: ["path", "content"],
      },
    },
  },
  call(input) {
    try {
      // Kreiraj parent direktorije ako ne postoje
      const dir = path.dirname(input.path);
      if (dir && dir !== ".") {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(input.path, input.content, "utf-8");
      return `✅ Fajl uspješno zapisan: ${input.path}`;
    } catch (e: any) {
      return `Greška pri pisanju fajla: ${e.message}`;
    }
  },
};

// ── 4. Editovanje fajla (find & replace) ─────────────────────────────────────

const editFileTool: Tool = {
  definition: {
    type: "function",
    function: {
      name: "edit_file",
      description:
        "Pronalazi i zamjenjuje specifičan tekst u fajlu. " +
        "Koristi za precizne izmjene umjesto ponovnog pisanja cijelog fajla. " +
        "old_text mora biti TAČAN match sadržaja u fajlu.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Putanja fajla koji treba editovati",
          },
          old_text: {
            type: "string",
            description: "Tačan tekst koji treba zamijeniti (mora se poklapati)",
          },
          new_text: {
            type: "string",
            description: "Novi tekst koji zamjenjuje old_text",
          },
        },
        required: ["path", "old_text", "new_text"],
      },
    },
  },
  call(input) {
    if (!fs.existsSync(input.path)) {
      return `Greška: fajl nije pronađen — ${input.path}`;
    }
    try {
      const content = fs.readFileSync(input.path, "utf-8");
      if (!content.includes(input.old_text)) {
        return `Greška: tekst nije pronađen u fajlu. Provjeri da li se tačno poklapa.`;
      }
      const updated = content.replace(input.old_text, input.new_text);
      fs.writeFileSync(input.path, updated, "utf-8");
      return `✅ Fajl uspješno editovan: ${input.path}`;
    } catch (e: any) {
      return `Greška pri editovanju: ${e.message}`;
    }
  },
};

// ── 5. Bash komanda ───────────────────────────────────────────────────────────

const bashTool: Tool = {
  definition: {
    type: "function",
    function: {
      name: "bash",
      description:
        "Pokreće shell komandu i vraća output. " +
        "Koristi za git operacije, pokretanje testova, instalaciju paketa, " +
        "kompajliranje koda, i ostale sistemske operacije. " +
        "Timeout je 30 sekundi.",
      parameters: {
        type: "object",
        properties: {
          command: {
            type: "string",
            description: "Shell komanda koja treba biti pokrenuta",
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
      return output || "(komanda završena bez outputa)";
    } catch (e: any) {
      if (e.code === "ETIMEDOUT") {
        return `Greška: komanda prekoračila timeout od 30 sekundi`;
      }
      // Vrati stderr + stdout čak i u slučaju greške
      const stderr = e.stderr ? e.stderr.toString() : "";
      const stdout = e.stdout ? e.stdout.toString() : "";
      return `Greška (exit code ${e.status}):\n${stderr || stdout || e.message}`;
    }
  },
};

// ── Export svih alata ─────────────────────────────────────────────────────────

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