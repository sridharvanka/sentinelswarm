import { Octokit } from '@octokit/rest';
import { createLocalPrBranch } from '@/lib/repo/git';
import type { PullRequestState, SwarmTicketState } from '@/lib/swarm/types';

export function isGitHubConfigured(): boolean {
  return Boolean(
    process.env.GITHUB_TOKEN?.trim() &&
      process.env.GITHUB_OWNER?.trim() &&
      process.env.GITHUB_REPO?.trim()
  );
}

/**
 * Opens a real GitHub Draft Pull Request via Octokit when GITHUB_TOKEN/OWNER/REPO
 * are configured, AND always commits a local git branch inside the live target repo
 * so the in-app HITL Review & Merge workflow works immediately out of the box.
 */
export async function createDraftPullRequest(
  state: SwarmTicketState,
  title: string,
  body: string
): Promise<PullRequestState> {
  const slug = state.issue_id.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  const branchName = `swarm/fix-${slug}`;

  const filesToCommit: Record<string, string> = {
    ...state.patch.file_contents,
  };
  if (state.reproduction.test_file && state.reproduction.test_code) {
    filesToCommit[state.reproduction.test_file] = state.reproduction.test_code;
  }

  // Always create the real local git branch in the live repo
  await createLocalPrBranch(branchName, `fix(${state.crash_context.service}): ${title}`, filesToCommit);

  const now = new Date().toISOString();

  if (isGitHubConfigured()) {
    try {
      const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN! });
      const owner = process.env.GITHUB_OWNER!;
      const repo = process.env.GITHUB_REPO!;
      const baseBranch = process.env.GITHUB_BASE_BRANCH || 'main';

      // Resolve base branch SHA
      const { data: baseRef } = await octokit.git.getRef({
        owner,
        repo,
        ref: `heads/${baseBranch}`,
      });
      const baseSha = baseRef.object.sha;

      // Create or reset remote branch
      try {
        await octokit.git.createRef({
          owner,
          repo,
          ref: `refs/heads/${branchName}`,
          sha: baseSha,
        });
      } catch {
        await octokit.git.updateRef({
          owner,
          repo,
          ref: `heads/${branchName}`,
          sha: baseSha,
          force: true,
        });
      }

      // Commit each modified/new file under target-repo/ on the remote branch
      for (const [relPath, content] of Object.entries(filesToCommit)) {
        const remotePath = `target-repo/${relPath}`;
        let existingSha: string | undefined;
        try {
          const existing = await octokit.repos.getContent({
            owner,
            repo,
            path: remotePath,
            ref: branchName,
          });
          if (!Array.isArray(existing.data) && 'sha' in existing.data) {
            existingSha = existing.data.sha;
          }
        } catch {
          existingSha = undefined;
        }

        await octokit.repos.createOrUpdateFileContents({
          owner,
          repo,
          path: remotePath,
          message: `swarm(${state.issue_id}): update ${relPath}`,
          content: Buffer.from(content, 'utf8').toString('base64'),
          branch: branchName,
          sha: existingSha,
        });
      }

      const { data: pr } = await octokit.pulls.create({
        owner,
        repo,
        title: `[SentinelSwarm] ${title}`,
        head: branchName,
        base: baseBranch,
        body,
        draft: true,
      });

      return {
        mode: 'github',
        branch: branchName,
        pr_number: pr.number,
        pr_url: pr.html_url,
        title: `[SentinelSwarm] ${title}`,
        body,
        status: 'DRAFT',
        created_at: now,
        merged_at: null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        mode: 'local',
        branch: branchName,
        pr_number: Math.floor(100 + Math.random() * 899),
        pr_url: null,
        title: `[SentinelSwarm] ${title}`,
        body: `${body}\n\n> _GitHub PR creation skipped (${msg}); created real local git branch \`${branchName}\` instead._`,
        status: 'DRAFT',
        created_at: now,
        merged_at: null,
      };
    }
  }

  return {
    mode: 'local',
    branch: branchName,
    pr_number: Math.floor(100 + Math.random() * 899),
    pr_url: null,
    title: `[SentinelSwarm] ${title}`,
    body,
    status: 'DRAFT',
    created_at: now,
    merged_at: null,
  };
}
