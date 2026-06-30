/**
 * starloop.config.example.mjs — StarLoop configuration template
 *
 * Copy this file to starloop.config.mjs and fill in your own values.
 * The config file is optional. All settings below can also be provided
 * via environment variables (which take precedence over the config file).
 *
 * Usage:
 *   cp starloop.config.example.mjs starloop.config.mjs
 *   # Then edit starloop.config.mjs to match your workspace
 */

export default {
  /**
   * Directory where ticket files (*.md) are stored.
   * Tickets can live anywhere — a shared workspace, iCloud, a separate repo.
   * StarLoop itself never needs to contain any ticket files.
   *
   * Override: RALPH_TICKETS_DIR env var
   * Default: <starloop-repo>/doc/tickets
   *
   * Example: '/Users/yourname/Library/Mobile Documents/com~apple~CloudDocs/方舟号/starloop-tickets'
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
};
