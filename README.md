# Swarm Studio

**Does this job need a team of AI agents, or just one?**

Swarm Studio gives the same job to a small team of AI agents and to a single agent. You pick the better result before you find out who wrote it. It keeps a record of your choices and what each side cost, and says you clearly prefer one only when that's unlikely to be luck.

It runs on your own computer, needs no code and works with a free local model.

On 15 invented jobs with a small local model, one agent's result was picked nine times, the team's four times and neither twice. Another AI made those picks without knowing who wrote what, so take them as a reason to try your own jobs, not as the answer. [More about the tests](#how-it-was-tested).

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
| [Ollama](https://docs.ollama.com/quickstart) | Free | Nowhere. The model runs on your computer | Install it, then run `ollama pull gemma4:e4b` (6.6 GB). If that's too big for your computer, `ollama pull qwen3.5:4b` (3.3 GB) is slower and less careful |
| [GitHub Copilot CLI](https://docs.github.com/en/copilot/concepts/agents/about-copilot-cli) | May use credits | To GitHub Copilot | Install it and sign in. Not retested since version 0.1 |

## Your first five minutes

1. Choose **Try a finished example**. Read both results, pick one, then see who wrote it.
2. Go back to the first page. Describe a job in a sentence, and add what the AI should know, one fact per line.
3. Choose **Draft a team for me**. You get two to four specialists, a way of working and a list of checks for a good result. Change anything you like, or start from one of the five templates instead. One of them writes things to send, such as an email, a letter or a post.
4. Choose **Run both**. With gemma4:e4b on a laptop, allow two to four minutes. Once you know what works for a kind of job, you can run only the team or only one agent.
5. Pick the better result and see who wrote it. Then copy it, ask for a change, or write a lesson for every later run to follow. **Copy** leaves out the note numbers.

![Choosing between two results](docs/choose.png)

## How it works

```mermaid
flowchart LR
  J["Your goal, notes and checks"] --> T["Team: specialists, then an editor"]
  J --> S["One agent, same material"]
  T --> A["AI checks, then one fix at most"]
  S --> B["AI checks, then one fix at most"]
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
- **You say what kind of result you want.** An answer or a plan opens with the answer and shows which note each fact came from. Something to send reads like an email or a post. With one wording for both, the small model wrote most of its decisions as letters.
- **Made-up facts are looked for.** A second AI check looks up every sentence in your notes. In something to send, the editor takes out what isn't there, because someone else will read it. In an answer it's only pointed out, after you've chosen, because the check can mistake a new suggestion for a made-up fact.
- **Gaps stay visible.** When your notes don't say who does something, the AI is told to write [who?] instead of making up a person. The app lists every gap as something to fill in.
- **One failure doesn't sink a run.** If a specialist doesn't finish, the editor carries on without them, and the result says so.
- **Agents only write.** They have no tools, so they can't send, buy or publish anything.

It's about 2,450 lines of JavaScript with no dependencies. Start with `lib/engine.js`, which runs a job, and `lib/prompts.js`, which holds every instruction sent to a model.

## The loop

| Step | What happens | Limit |
| --- | --- | --- |
| Goal | You write the job, the facts and the checks | 1 to 5 checks |
| Plan | You, a template or the AI draft the team | Nothing runs until you say so |
| Execute | The team and the single agent work from the same material | The most calls a run can make is shown before it starts. It stops after 30 minutes with Ollama or 10 with Copilot |
| Verify | Each reply is checked for its format and for citations to notes that don't exist | One retry per step. If Ollama drops a request, it's sent again up to twice |
| Evaluate | An AI marks the checks and lessons and looks up the facts in your notes, then you choose blind | The first 40 sentences. One fix, kept only if it leaves fewer problems, or no more and removes a giveaway |
| Learn | You turn a complaint into a lesson, and the team becomes a new version | 8 lessons, and you can remove any of them |
| Improve | Both sides follow the lesson next time, and the record compares versions | No verdict before 5 comparisons |

![A team's record over two versions](docs/record.png)

*These choices are invented too.*

## How it was tested

All of this was measured while building the app, with invented jobs and notes, on a laptop without a graphics card. The model was gemma4:e4b unless another is named.

### A team against one agent

Both did the same 15 jobs. Another AI picked the better result of each pair without knowing who wrote it.

| Invented jobs | One agent picked | Team picked | Neither | AI calls: one agent, team |
| --- | --- | --- | --- | --- |
| Five messages to send | 4 | 1 | 0 | 21, 30 |
| Five more, after changing one specialist | 3 | 1 | 1 | 18, 33 |
| Five decisions and plans | 2 | 2 | 1 | 19, 35 |
| **All 15** | **9** | **4** | **2** | **58, 98** |

A second AI saw the last ten pairs in the opposite order and agreed nine times. Each job took 1:47 to 3:40 minutes for both sides together. On messages, the team usually lost because its editor had left out something the reader needed.

The picks were made before two fixes that came out of these runs:

- **Made-up people.** Both plans for one job gave work to people who aren't in the notes. Now the AI is told to write [who?] instead. On five new planning jobs, run twice each, plans with made-up people went from 3 of 10 to none. One still made up job titles.
- **Wrong weekdays.** The same job had a plan that said "Friday 3 June", although its notes make that a Wednesday. The app now points this out. By its own count, wrong weekdays in the ten plans went from 9 of 30 with the old instruction to 2 of 40 with the new one.

### What the checks can and can't do

- **Marking your checks.** A separate AI agent wrote 20 results and marked 80 checks on them. gemma4:e4b agreed on 77 and qwen3.5:4b on 73. The same results were used to improve the prompt, so expect a little less on new ones.
- **Looking up facts.** In things to send, it found 48 of 54 wrong sentences and flagged none of 64 right ones. In decisions and plans, it found 22 of 30 wrong ones but also flagged 8 of 30 right ones, nearly all of them new suggestions such as "Aim to feed 40 people". That's why the app cleans up things to send and only points things out in the rest. None of these sentences were used to choose its wording. qwen3.5:4b found just as many in things to send, but it also flagged 5 of the 64 right ones, and the editor may take those out. In decisions and plans, it found 17 of 30 and flagged 7 of 30.
- **Fixing one thing and leaving the rest.** Asked to fix planted mistakes in five drafts, four times each, it removed all of them and left 115 of 132 other sentences as they were. With the first wording it was 13 of 66. The wording was chosen on these drafts. In four results fixed in later jobs, all 33 other sentences stayed the same. A request of your own can change more: "Make it shorter" rewrote the whole text.
- **"Worth checking" is only a hint.** These rules compare numbers, dates and weekdays with your notes, without AI. They pointed at 29 of 90 wrong sentences and 17 of 90 right ones. They were improved after seeing those sentences, so that flatters them. On new decisions and plans they did little better than guessing, 11 of 30 wrong ones and 9 of 30 right ones, because a good plan has numbers of its own. There you see both lists, and together they pointed at 27 of the 30 wrong ones and 15 of the 30 right ones. The surest sign is a number that comes from a different note than the one cited, which was a real mistake 12 of 14 times.
- **Knowing what you want.** "Draft a team for me" told decisions and plans from things to send in all 24 test jobs, with either model. Twelve of those were used to choose its wording.
- **The verdict is hard to fool.** In a simulation of people with no real preference, 2.1% were ever told they clearly preferred one side within 40 comparisons. With a true 80% preference, 89% got a clear answer, after a median of 19 comparisons. Five comparisons are a hint, not proof.

`npm test` runs 73 tests. `npm run evaluate` shows today's scores for "worth checking", and `npm run evaluate -- --model=gemma4:e4b` also measures the marks, the facts and the fixes with a model you have. That took about 25 minutes here. `npm run scenario -- --model=gemma4:e4b` repeats the second five messages, then lets you choose blind. Add `--jobs=decisions` for the decisions and plans.

**What this doesn't show:** which is better for your jobs, or with a larger model, or that the app saves anyone time. The picks were an AI's, and nobody has used it on their own work yet.

## Privacy

- The server answers only your own computer, and refuses requests from other websites.
- Teams and runs are saved in `~/.swarm-studio` as plain files. They aren't encrypted, and runs include your notes. Your browser also keeps the job you're working on. **Delete every run** on the Record page removes the runs and that job.
- With Ollama, your goal and notes stay on your computer. With Copilot CLI, your goal, notes and drafts go to GitHub Copilot under your account. The app asks before every run.
- An exported team leaves out your goal and notes but keeps its lessons, so read those before you share it.
- The online example is a plain page on GitHub Pages. It has no AI behind it, and nothing you type there is sent anywhere.
- There's no tracking in the app.

## Limitations

- It's been tested with two small local models on invented jobs. The Copilot route hasn't been retested in this version.
- The record is one person's taste.
- The app spots giveaways by pattern. It can miss some, and it sometimes suspects plain advice. You may also start to recognize how a team writes, which weakens the blind choice.
- Both AI checks use the same model that wrote the result, so they can share its blind spots. The fact check often accepts wrong sums and claims about "most people". In the tests it also passed "it has been fixed" and missed two made-up people in a plan.
- A plan can still give work to someone who's away. With a small model, a notice or a post can come out like a letter, with a greeting and a sign-off.
- It's for short text jobs. Notes stop at 4,500 characters.
- Notes can contain instructions aimed at the AI. The prompts tell it to ignore them, which helps but doesn't guarantee it. Without tools, the worst result is a misleading answer.
- "Worth checking" reads number words in English only, and dates only when the month is a word.

## Roadmap

1. Watch five product managers use it on their own jobs. See whether the verdict changes what they build, and whether at least three would use it again.
2. Find out why the team's editor leaves things out, and test a change on new jobs.
3. Compare two teams or two models, not only a team and one agent.
4. Let a second person choose blind on the same results.
5. Export a finished comparison as one page to share.

## How AI helped build this

I wrote the brief, set the limits and chose the direction. An AI coding agent, GitHub Copilot running Claude models, wrote most of the code, the tests and this README. Separate AI agents reviewed the code for each version and made the blind picks above. Agents that hadn't seen the code wrote and labeled 332 of the 527 test sentences. The agent that wrote the code did the other 195, along with the message, planning and drafting jobs, which is a weaker test.

## License

[MIT](LICENSE). You can use, change and share this code, as long as you keep the copyright notice.
