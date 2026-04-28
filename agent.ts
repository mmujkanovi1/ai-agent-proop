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

// ── Banner ───────────────────────────────────────────────────────────────────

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

  // Inner loop: execute tools until the model finishes
  while (response.wantsToUseTools) {
    console.log();

    // Execute all requested tool calls in parallel
    const toolResults = await Promise.all(
      response.toolCalls.map(async (tc) => {
        const toolName = tc.function.name;
        let input: Record<string, string>;

        // Parse arguments
        try {
          input = JSON.parse(tc.function.arguments);
        } catch {
          input = {};
        }

        console.log(
          clr(YELLOW, `  🔧 ${toolName}`) +
            clr(DIM, `(${tc.function.arguments})`)
        );

        const tool = findTool(toolName);
        let result: string;

        if (tool) {
          result = await tool.call(input);
        } else {
          result = `Error: unknown tool '${toolName}'`;
        }

        // Show short preview of the result
        const preview =
          result.length > 100 ? result.slice(0, 100) + "..." : result;

        console.log(
          clr(DIM, `     → ${preview.replace(/\n/g, " ")}`)
        );

        return {
          role: "tool" as const,
          tool_call_id: tc.id,
          content: result,
        };
      })
    );

    // Add assistant response + tool results to conversation
    conversation.push(response.toMessage());
    toolResults.forEach((tr) => conversation.push(tr));

    // Send updated conversation to the model
    console.log(clr(GREEN + BOLD, "\n🤖 Agent:"));
    response = await sendMessage(conversation);
  }

  // Add final response to history
  conversation.push(response.toMessage());
}

// ── Harness (outer loop) ──────────────────────────────────────────────────────

async function main() {
  printBanner();

  const conversation: ChatCompletionMessageParam[] = [];
  const rl = createReadline();

  // Check connection to LM Studio
  console.log(
    clr(DIM, "Checking connection to LM Studio (localhost:1234)...")
  );

  try {
    const response = await fetch("http://localhost:1234/v1/models");

    if (response.ok) {
      console.log(clr(GREEN, "✅ LM Studio is available!\n"));
    } else {
      throw new Error(`HTTP ${response.status}`);
    }
  } catch {
    console.log(
      clr(YELLOW, "⚠️  LM Studio is not available at localhost:1234")
    );
    console.log(
      clr(DIM, "   Start LM Studio and load the qwen2.5-coder-14b-instruct model.")
    );
    console.log(
      clr(DIM, "   The agent will still attempt to send requests...\n")
    );
  }

  // REPL loop
  while (true) {
    let userInput: string;

    try {
      userInput = await askQuestion(
        rl,
        clr(CYAN + BOLD, "You> ")
      );
    } catch {
      // EOF (Ctrl+D)
      console.log(clr(DIM, "\nGoodbye! 👋"));
      break;
    }

    userInput = userInput.trim();

    if (!userInput) continue;

    // Special commands
    if (
      userInput.toLowerCase() === "exit" ||
      userInput.toLowerCase() === "quit"
    ) {
      console.log(clr(DIM, "\nGoodbye! 👋"));
      break;
    }

    if (userInput.toLowerCase() === "clear") {
      conversation.length = 0;
      console.log(clr(GREEN, "✅ Conversation reset.\n"));
      continue;
    }

    if (userInput.toLowerCase() === "history") {
      console.log(
        clr(DIM, `\nConversation has ${conversation.length} messages.\n`)
      );
      continue;
    }

    // Add user message to history
    conversation.push({ role: "user", content: userInput });

    try {
      await runAgentLoop(conversation);
    } catch (e: any) {
      // Remove failed user message
      conversation.pop();

      if (
        e.code === "ECONNREFUSED" ||
        e.cause?.code === "ECONNREFUSED"
      ) {
        console.log(
          clr(RED, "\n❌ Unable to connect to LM Studio.")
        );
        console.log(
          clr(DIM, "   Make sure LM Studio is running and a model is loaded.\n")
        );
      } else if (e.status === 404) {
        console.log(clr(RED, "\n❌ Model not found."));
        console.log(
          clr(
            DIM,
            "   Make sure 'qwen2.5-coder-14b-instruct' is loaded in LM Studio.\n"
          )
        );
      } else {
        console.log(
          clr(RED, `\n❌ Error: ${e.message}\n`)
        );
      }
    }

    console.log();
  }

  rl.close();
}

// ── Start ─────────────────────────────────────────────────────────────────────

main().catch((e) => {
  console.error(clr(RED, `Fatal error: ${e.message}`));
  process.exit(1);
});