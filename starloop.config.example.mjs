/**
 * starloop.config.example.mjs — configuration for a StarLoop *instance*
 *
 * StarLoop/ is the framework. Copy this file into your *instance* project root
 * (not into the framework repo unless you are only hacking the framework itself):
 *
 *   cp /path/to/StarLoop/starloop.config.example.mjs ./starloop.config.mjs
 *   node /path/to/StarLoop/bin/ralph-loop.mjs status
 *
 * See StarRod `.pb/design/starloop-framework-vs-instance.md`.
 *
 * The config file is optional. Environment variables take precedence where noted.
 */

export default {
  /**
   * Optional display name for this instance (StarWatch queue label).
   * Default: instance package.json "name" or instance directory basename.
   */
  queueName: null,

  /**
   * Directory where ticket files (*.md) are stored (relative to instance root
   * unless absolute).
   *
   * Override: RALPH_TICKETS_DIR env var
   * Default: <instance>/doc/tickets
   */
  ticketsDir: null,

  /**
   * Root directory where your target projects live.
   * Used by the planning (thinking wheel) tools when scanning for candidates.
   *
   * Override: STARLOOP_PROJECTS_ROOT env var
   * Default: current working directory
   *
   * Example: '/Users/yourname/Projects'
   */
  projectsRoot: null,

  /**
   * Additional filesystem paths that Claude Code is allowed to read or modify
   * when executing tickets. The queue repository itself is always allowed.
   * Add paths here for any companion workspaces or shared scripts.
   *
   * Override: STARLOOP_EXTRA_PATHS env var (colon-separated, like PATH)
   * Default: [] (only the queue repository itself)
   *
   * Example:
   *   extraAllowedPaths: [
   *     '/Users/yourname/workspace/shared-scripts',
   *     '/Users/yourname/Projects/my-main-project',
   *   ]
   */
  extraAllowedPaths: [],

  /**
   * Additional safety rules appended to the Claude prompt.
   * Each string becomes a bullet point in the Safety section.
   *
   * Override: not available via env var (config file only)
   * Default: []
   *
   * Example:
   *   extraSafetyRules: [
   *     'Do not modify any file under src/generated/.',
   *     'Always run the linter after using claude.',
   *   ]
   */
  extraSafetyRules: [],

  /**
   * Regex pattern (as a string) for project names to exclude from
   * planning recommendations. Useful to skip demo, poc, or archived repos.
   *
   * Override: STARLOOP_EXCLUDE_PATTERN env var
   * Default: null (no exclusions)
   *
   * Example: '^(demo|poc|archived-.*)$'
   */
  excludePattern: null,

  /**
   * Label recorded on every audit log entry (claude-start/claude-finish/
   * thinking-start/thinking-finish) to identify which machine produced it.
   * Useful once multiple machines report into a shared control plane —
   * see doc/design-traceability-and-control-center.md.
   *
   * Override: RALPH_WORKER_ID env var
   * Default: os.hostname()
   *
   * Example: 'mac-mini-home'
   */
  workerId: null,

  /**
   * Execution engine for once/loop/thinking.
   * - null / omitted: prefer `codex` if available, else `claude-code`, else `codebuddy`
   * - 'codex': force Codex CLI (`codex exec --full-auto`)
   * - 'claude-code': force Claude Code (`claude -p`)
   * - 'codebuddy': force CodeBuddy Code (`codebuddy -p -y`)
   *
   * Override: RALPH_ENGINE env var or --engine=<name> CLI flag
   */
  engine: null,

  /**
   * StarWatch integration (doc/design-traceability-and-control-center.md
   * Part 2) — optional. StarWatch is a separate project (sibling repo) that
   * multiple StarLoop workers can report status/audit logs to and request
   * ticket approvals from. If `starwatch.url` is not set, bin/starwatch-
   * reporter.mjs is a complete no-op — ralph-loop.mjs itself never makes
   * network calls regardless of this setting.
   *
   * Override: STARWATCH_URL env var
   * Default: none (reporter disabled)
   *
   * Example:
   *   starwatch: { url: 'http://mac-mini.local:4173' }
   */
  starwatch: { url: null },
};
