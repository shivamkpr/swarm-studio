# Swarm Studio

**Does this job need a team of AI agents, or just one?**

Swarm Studio gives the same job to a small team of AI agents and to a single agent. You pick the better result before you find out who wrote it. It keeps a record of your choices and what each side cost, and says you clearly prefer one only when that's unlikely to be luck.

It runs on your own computer, needs no code and works with a free local model.

**[Try the finished example online](https://shivamkpr.github.io/swarm-studio/#/run/sample)**. It takes a minute, and there's nothing to install.

![Two unlabeled results, a choice, then the reveal](docs/demo.gif)

*The print studio, both results and all the figures here are invented. The example was written by hand, and no AI ran.*

## Who it's for

Product managers, and anyone else who keeps hearing that a job needs a swarm of agents and wants to check before building or buying one.

## The problem

A team of agents makes several AI calls where one agent makes a few. Whether that buys a better answer depends on the job, and published results point both ways:

- Across different kinds of task, teams did anywhere from 80.8% better to 70.0% worse than one agent ([paper](https://arxiv.org/abs/2512.08296)).
- With the same thinking budget, one agent matched or beat teams on multi-step reasoning ([paper](https://arxiv.org/abs/2604.02460)).
- Anthropic's research team of agents beat one agent by 90.2% on its own test. Systems like it used about 15 times the tokens of a chat ([post](https://www.anthropic.com/research/multi-agent-research-system)).

None of that tells you about your job. You have to try it.

## What other tools leave open

Building a team is already easy. [CrewAI](https://docs-platform.crewai.com/platform/en/features/crew-studio) drafts one from a description. [Relevance AI](https://relevanceai.com/docs/build/agents/evals/introduction.md) scores teams and tracks their cost. [LangSmith](https://docs.langchain.com/langsmith/annotation-queues) shows two runs side by side for review.

Those pages don't describe a way to test a team against one agent with the names hidden. That's based on documentation, not on using every product, so somebody may offer it.

Letting an AI choose doesn't settle it either, because AI judges tend to favor an answer for its position ([paper](https://arxiv.org/abs/2406.07791)). Here a person chooses, and the order is random.

## Install and run

You need [Node.js](https://nodejs.org) 22 or newer. There's nothing else to install.

```
git clone https://github.com/shivamkpr/swarm-studio.git
cd swarm-studio
npm start
```

Open http://127.0.0.1:4317. The finished example works straight away. To run your own jobs, you also need one of these:

| AI | Cost | Where your notes go | Setup |
| --- | --- | --- | --- |
| [Ollama](https://docs.ollama.com/quickstart) | Free | Nowhere. The model runs on your computer | Install it, then run `ollama pull gemma4:e4b` (6.6 GB) or `ollama pull qwen3.5:4b` (3.3 GB, less careful) |
| [GitHub Copilot CLI](https://docs.github.com/en/copilot/concepts/agents/about-copilot-cli) | May use credits | To GitHub Copilot | Install it and sign in. Not retested since version 0.1 |

## Your first five minutes

1. Choose **Try a finished example**. Read both results, pick one, then see who wrote it.
2. Go back to the first page. Describe a job in a sentence, and add what the AI should know, one fact per line.
3. Choose **Draft a team for me**. You get two to four specialists, a way of working and a list of checks for a good result. Change anything you like, or start from one of the four templates instead.
4. Choose **Run both**. With a small model on a laptop, allow two or three minutes.
5. Pick the better result and see who wrote it. Then ask for a change, or write a lesson for every later run to follow.

![Choosing between two results](docs/choose.png)

## How it works

```mermaid
flowchart LR
  J["Your goal, notes and checks"] --> T["Team: specialists, then an editor"]
  J --> S["One agent, same material"]
  T --> A["AI check, then one fix at most"]
  S --> B["AI check, then one fix at most"]
  A --> H["Two results, no names, random order"]
  B --> H
  H --> Y["You choose, then see who wrote it"]
  Y --> L["Lessons and the record"]
  L --> J
```

![A team and a single agent at work on the same job](docs/running.png)

A team can work in three ways. A coordinator picks who is needed, everyone works at once, or each specialist builds on the one before.

The decisions that matter most:

- **One agent gets a fair chance.** It receives the same notes, assignments, checks and lessons as the team. Otherwise the team could win just by having better instructions.
- **The choice is blind.** The order is drawn after both have finished. Until you choose, the browser isn't sent the names, the costs or the AI's own marks. The app also looks for results that give themselves away, with a line such as "the Skeptic warned". The AI check asks for one rewrite. If the result still does it, the comparison doesn't count towards the record.
- **Checks come first.** You write down what a good result looks like before you see one.
- **One failure doesn't sink a run.** If a specialist doesn't finish, the editor carries on without them, and the result says so.
- **Agents only write.** They have no tools, so they can't send, buy or publish anything.

It's about 2,100 lines of JavaScript with no dependencies. Start with `lib/engine.js`, which runs a job, and `lib/prompts.js`, which holds every instruction sent to a model.

## The loop

| Step | What happens | Limit |
| --- | --- | --- |
| Goal | You write the job, the facts and the checks | 1 to 5 checks |
| Plan | You, a template or the AI draft the team | Nothing runs until you say so |
| Execute | The team and the single agent work from the same material | The most calls a run can make is shown before it starts. It stops after 30 minutes with Ollama or 10 with Copilot |
| Verify | Each reply is checked for its format and for citations to notes that don't exist | One retry per step |
| Evaluate | An AI marks the checks and lessons, then you choose blind | One fix, kept only if a second AI check scores it higher or it removes a giveaway |
| Learn | You turn a complaint into a lesson, and the team becomes a new version | 8 lessons, and you can remove any of them |
| Improve | Both sides follow the lesson next time, and the record compares versions | No verdict before 5 comparisons |

![A team's record over two versions](docs/record.png)

*These choices are invented too.*

## How it was tested

All of this was measured while building this version, with invented jobs and notes.

- **Real runs.** Twelve comparisons on a laptop without a graphics card, five with qwen3.5:4b and seven with gemma4:e4b. All twelve finished, each in 1.5 to 3 minutes. The team made 5 to 8 calls and the single agent 2 to 5.
- **The AI check is good, not perfect.** A separate AI agent wrote 20 results and marked 80 checks on them. gemma4:e4b agreed on 77 and qwen3.5:4b on 73. The first prompt scored 75 and 36, because the smaller model often stopped after one check. The same results were used to improve the prompt, so expect a little less on new ones.
- **The verdict is hard to fool.** In a simulation of people with no real preference, 2.1% were ever told they clearly preferred one side within 40 comparisons. With a true 80% preference, 89% got a clear answer, after a median of 19 comparisons. Five comparisons are a hint, not proof.
- **"Worth checking" is a hint too.** It only matches numbers. On 180 unseen sentences it pointed at 29 of the 90 wrong ones and 28 of the 90 right ones, so it can't tell you what's wrong. Fixing the causes of many false alarms has since brought that to 29 and 17 on the same sentences. What it can do is state a fact for you to check, such as "“50” isn't in your notes". One kind has held up: when a number came from a different note than the one cited, it was a real mistake all four times it came up unseen.

`npm test` runs 50 tests. `npm run evaluate` prints today's scores for "worth checking", and `npm run evaluate -- --model=gemma4:e4b` marks the 80 checks with a model you have.

**What this doesn't show:** that teams beat one agent, or that the app saves anyone time. It hasn't been tried by users yet.

## Privacy

- The server answers only your own computer, and refuses requests from other websites.
- Teams and runs are saved in `~/.swarm-studio` as plain files. They aren't encrypted, and runs include your notes. Your browser also keeps the job you're working on. **Delete every run** on the Record page removes the runs and that job.
- With Ollama, your goal and notes stay on your computer. With Copilot CLI, your goal, notes and drafts go to GitHub Copilot under your account. The app asks before every run.
- An exported team leaves out your goal and notes but keeps its lessons, so read those before you share it.
- The online example is a plain page on GitHub Pages. It has no AI behind it, and nothing you type there is sent anywhere.
- There's no tracking in the app.

## Limitations

- It's been tested with two small local models on five invented jobs. The Copilot route hasn't been retested in this version.
- The record is one person's taste.
- The app spots giveaways by pattern. It can miss some, and it sometimes suspects plain advice. You may also start to recognize how a team writes, which weakens the blind choice.
- The AI check uses the same model that wrote the answer, so it can share its blind spots.
- It's for short text jobs. Notes stop at 4,500 characters.
- Notes can contain instructions aimed at the AI. The prompts tell it to ignore them, which helps but doesn't guarantee it. Without tools, the worst result is a misleading answer.
- "Worth checking" reads number words in English only.

## Roadmap

1. Watch five product managers use it on their own jobs, and see whether the verdict changes what they build.
2. Compare two teams or two models, not only a team and one agent.
3. Let a second person choose blind on the same results.
4. Export a finished comparison as one page to share.

## How AI helped build this

I wrote the brief, set the limits and chose the direction. An AI coding agent, GitHub Copilot running Claude models, wrote most of the code, the tests and this README. Separate AI agents reviewed the code three times, and wrote and labeled the test sentences without seeing it.

## License

[MIT](LICENSE). You can use, change and share this code, as long as you keep the copyright notice.
