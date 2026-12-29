// T3 Code workflow: test each new Cinderline pull request, report, and ask before fixing.
// Copy to ~/.t3/workflows/ and set PROJECT to your clone of the Claude repository.
const { workflow, agent, ask, stop, skip, title, subject, pullRequests, PullRequest } = T3;

const PROJECT = "/absolute/path/to/Claude"; // change this
// The repository is public and testing a pull request runs its code on your computer,
// so only pull requests from these accounts are tested.
const TRUSTED = ["michaelbarbieri38-crypto"];

workflow(
  "cinderline-pr-tests",
  { version: 1, payload: PullRequest, triggers: [pullRequests.opened({ project: PROJECT })], concurrency: 1 },
  Effect.fn(function* (pr) {
    const login = pr.author?.login;
    if (!TRUSTED.includes(login)) return yield* skip(`author ${login ?? "unknown"} is not trusted`);

    yield* title(`Test #${pr.number} ${pr.title}`);
    yield* subject(pr);

    const tested = yield* agent("test", {
      project: PROJECT,
      workspace: { type: "worktree", baseRef: `origin/${pr.baseBranch}`, startFromOrigin: true },
      timeout: "45 minutes",
      brief: [
        `Test pull request ${pr.url}. Check it out with: gh pr checkout ${pr.number} --detach`,
        "If it changes nothing under cinderline/, run nothing and return relevant: false.",
        "Otherwise, in cinderline/, run: npm ci, npm test, npm run build, npm run smoke.",
        "The smoke test needs Playwright; if it is not installed, say so instead of calling it a failure.",
        'The smoke test can fail at "squads moved" on a slow machine. If it does, run it twice more and report all results.',
        "Do not edit, commit, push or comment. Report what ran, what failed, and the likely cause.",
      ].join("\n"),
      returns: Schema.Struct({ relevant: Schema.Boolean, passed: Schema.Boolean, report: Schema.String }),
    });

    if (!tested.value.relevant) return yield* skip("does not touch cinderline/");
    if (tested.value.passed) return yield* stop("tests passed");

    const answer = yield* ask("fix", {
      title: `Cinderline tests failed on #${pr.number}. Fix them?`,
      choices: ["fix", "leave it"],
      data: tested.value.report,
    });
    if (Option.isNone(answer) || answer.value.choice !== "fix") return yield* stop("left as is");

    yield* agent("apply-fix", {
      thread: tested.thread,
      timeout: "1 hour",
      brief: [
        "Fix the failures you reported. Do not skip, disable or weaken any test.",
        `Rerun the tests, then commit and push to the pull request's branch, ${pr.headBranch}. Do not force-push or merge.`,
      ].join("\n"),
    });
  }),
);
