import * as readline from "readline";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { sendMessage } from "./client";
import { findTool } from "./tools";

// ── Terminal colors ──────────────────────────────────────────────────────────

const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const CYAN = "\x1b[36m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const RED = "\x1b[31m";
const DIM = "\x1b[2m";

function clr(color: string, text: string) {
    return `${color}${text}${RESET}`;
  }


// ── Banner ─────────────────────────────────────────────────────────────────────

function printBanner() {
    console.log();
    console.log(clr(CYAN + BOLD, "╔═══════════════════════════════════════╗"));
    console.log(clr(CYAN + BOLD, "║        🤖  PROOP AI AGENT 🤖          ║"));
    console.log(clr(CYAN + BOLD, "║   qwen2.5-coder-14b-instruct local    ║"));
    console.log(clr(CYAN + BOLD, "╚═══════════════════════════════════════╝"));
    console.log();
    console.log(clr(DIM, " Tools: read_file, list_files, write_file, edit_file, bash"));
    console.log(clr(DIM, " Type 'exit' or 'quit' to exit"));
    console.log(clr(DIM, " Type 'clear' to reset the conversation"));
    console.log();
}

// ── Prompt helper ─────────────────────────────────────────────────────────────
 
function createReadline() {
    return readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
  }
   
  function askQuestion(rl: readline.Interface, query: string): Promise<string> {
    return new Promise((resolve) => {
      rl.question(query, resolve);
    });
  }
   
  // ── Agent loop ────────────────────────────────────────────────────────────────
   
  async function runAgentLoop(
    conversation: ChatCompletionMessageParam[]
  ): Promise<void> {
    console.log(clr(GREEN + BOLD, "\n🤖 Agent:"));
   
    let response = await sendMessage(conversation);
   
    // Unutarnji loop: izvršavaj alate dok model ne završi
    while (response.wantsToUseTools) {
      console.log(); // Razmak nakon teksta (ako postoji)
   
      // Paralelno izvrši sve tražene tool callove
      const toolResults = await Promise.all(
        response.toolCalls.map(async (tc) => {
          const toolName = tc.function.name;
          let input: Record<string, string>;
   
          // Parsiraj argumente
          try {
            input = JSON.parse(tc.function.arguments);
          } catch {
            input = {};
          }
   
          console.log(clr(YELLOW, `  🔧 ${toolName}`) + clr(DIM, `(${tc.function.arguments})`));
   
          const tool = findTool(toolName);
          let result: string;
   
          if (tool) {
            result = await tool.call(input);
          } else {
            result = `Greška: nepoznati alat '${toolName}'`;
          }
   
          // Prikaži kratak preview rezultata
          const preview = result.length > 100 ? result.slice(0, 100) + "..." : result;
          console.log(clr(DIM, `     → ${preview.replace(/\n/g, " ")}`));
   
          return {
            role: "tool" as const,
            tool_call_id: tc.id,
            content: result,
          };
        })
      );
   
      // Dodaj assistant odgovor + tool rezultate u razgovor
      conversation.push(response.toMessage());
      toolResults.forEach((tr) => conversation.push(tr));
   
      // Pošalji ažurirani razgovor modelu
      console.log(clr(GREEN + BOLD, "\n🤖 Agent:"));
      response = await sendMessage(conversation);
    }
   
    // Dodaj završni odgovor u historiju
    conversation.push(response.toMessage());
  }

// ── Harness (outer loop) ──────────────────────────────────────────────────────
 
async function main() {
    printBanner();
   
    const conversation: ChatCompletionMessageParam[] = [];
    const rl = createReadline();
   
    // Provjeri konekciju na LM Studio
    console.log(clr(DIM, "Provjeravam konekciju na LM Studio (localhost:1234)..."));
    try {
      const response = await fetch("http://localhost:1234/v1/models");
      if (response.ok) {
        console.log(clr(GREEN, "✅ LM Studio je dostupan!\n"));
      } else {
        throw new Error(`HTTP ${response.status}`);
      }
    } catch {
      console.log(clr(YELLOW, "⚠️  LM Studio nije dostupan na localhost:1234"));
      console.log(clr(DIM, "   Pokreni LM Studio i učitaj qwen2.5-coder-14b-instruct model."));
      console.log(clr(DIM, "   Agent će svejedno pokušati slati zahtjeve...\n"));
    }
   
    // REPL petlja
    while (true) {
      let userInput: string;
   
      try {
        userInput = await askQuestion(rl, clr(CYAN + BOLD, "Ti> "));
      } catch {
        // EOF (Ctrl+D)
        console.log(clr(DIM, "\nDoviđenja! 👋"));
        break;
      }
   
      userInput = userInput.trim();
   
      if (!userInput) continue;
   
      // Specijalne komande
      if (userInput.toLowerCase() === "exit" || userInput.toLowerCase() === "quit") {
        console.log(clr(DIM, "\nDoviđenja! 👋"));
        break;
      }
   
      if (userInput.toLowerCase() === "clear") {
        conversation.length = 0;
        console.log(clr(GREEN, "✅ Razgovor resetovan.\n"));
        continue;
      }
   
      if (userInput.toLowerCase() === "history") {
        console.log(clr(DIM, `\nRazgovor ima ${conversation.length} poruka.\n`));
        continue;
      }
   
      // Dodaj korisnikovu poruku u historiju
      conversation.push({ role: "user", content: userInput });
   
      try {
        await runAgentLoop(conversation);
      } catch (e: any) {
        // Ukloni neuspješnu korisnikovu poruku
        conversation.pop();
   
        if (e.code === "ECONNREFUSED" || e.cause?.code === "ECONNREFUSED") {
          console.log(clr(RED, "\n❌ Nije moguće povezati se na LM Studio."));
          console.log(clr(DIM, "   Provjeri da li je LM Studio pokrenut i model učitan.\n"));
        } else if (e.status === 404) {
          console.log(clr(RED, "\n❌ Model nije pronađen."));
          console.log(clr(DIM, `   Provjeri da li je 'qwen2.5-coder-14b-instruct' učitan u LM Studio.\n`));
        } else {
          console.log(clr(RED, `\n❌ Greška: ${e.message}\n`));
        }
      }
   
      console.log(); // Razmak između turnova
    }
   
    rl.close();
    
  }

// ── Pokretanje ─────────────────────────────────────────────────────────────────
 
main().catch((e) => {
    console.error(clr(RED, `Fatalna greška: ${e.message}`));
    process.exit(1);
  });
   