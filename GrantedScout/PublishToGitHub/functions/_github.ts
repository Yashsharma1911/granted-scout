import { FunctionError } from "@uipath/coded-functions-js-sdk";

export interface ManifestEntry {
  id: string;
  number: number;
  date: string;
  short_name: string;
  category?: string | null;
  [key: string]: unknown;
}

export interface Manifest {
  updated?: string;
  ideas: ManifestEntry[];
}

export interface RepoFile {
  path: string;
  content: string;
  /** "base64" for binary files; text by default */
  encoding?: "utf-8" | "base64";
}

const GITHUB_TIMEOUT_MS = 15_000;

// A small GitHub client for committing several files at once through the Git Data API.
export function github(token: string, owner: string, repo: string) {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "granted-maestro",
  };
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: body ? { ...headers, "Content-Type": "application/json" } : headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    });
    return res;
  };
  const ok = async <T>(res: Response, what: string): Promise<T> => {
    if (!res.ok) throw new FunctionError(`GitHub ${what} failed (${res.status}): ${await res.text()}`, { errorCode: "GITHUB_FAILED" });
    return (await res.json()) as T;
  };

  return {
    async headCommit(branch: string): Promise<{ commit: string; tree: string }> {
      const ref = await ok<{ object: { sha: string } }>(await call("GET", `/git/ref/heads/${branch}`), `reading branch ${branch}`);
      const commit = await ok<{ tree: { sha: string } }>(await call("GET", `/git/commits/${ref.object.sha}`), "reading the head commit");
      return { commit: ref.object.sha, tree: commit.tree.sha };
    },

    async ensureBranch(branch: string, from: string): Promise<void> {
      const res = await call("GET", `/git/ref/heads/${branch}`);
      if (res.ok) return;
      if (res.status !== 404) await ok(res, `reading branch ${branch}`);
      const src = await ok<{ object: { sha: string } }>(await call("GET", `/git/ref/heads/${from}`), `reading branch ${from}`);
      const made = await call("POST", "/git/refs", { ref: `refs/heads/${branch}`, sha: src.object.sha });
      // Another run may have created it a moment ago.
      if (!made.ok && made.status !== 422) await ok(made, `creating branch ${branch}`);
    },

    async exists(path: string, branch: string): Promise<boolean> {
      const res = await call("GET", `/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(branch)}`);
      if (res.status === 404) return false;
      await ok(res, `checking ${path}`);
      return true;
    },

    async readText(path: string, branch: string): Promise<string | null> {
      const res = await call("GET", `/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(branch)}`);
      if (res.status === 404) return null;
      const file = await ok<{ content?: string }>(res, `reading ${path}`);
      return file.content ? new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g, "")), (c) => c.charCodeAt(0))) : "";
    },

    async readManifest(branch: string): Promise<Manifest> {
      const res = await call("GET", `/contents/data/ideas.json?ref=${encodeURIComponent(branch)}`);
      if (res.status === 404) return { ideas: [] };
      const file = await ok<{ content?: string; encoding?: string; download_url?: string }>(res, "reading data/ideas.json");
      // Files over 1 MB come back without inline content.
      const text = file.content
        ? new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g, "")), (c) => c.charCodeAt(0)))
        : await (await fetch(file.download_url!, { headers: { Authorization: headers.Authorization }, signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS) })).text();
      try {
        const parsed = JSON.parse(text) as Manifest;
        return { ...parsed, ideas: Array.isArray(parsed.ideas) ? parsed.ideas : [] };
      } catch {
        throw new FunctionError("data/ideas.json is not valid JSON; fix it by hand before the next publish", { errorCode: "MANIFEST_INVALID" });
      }
    },

    async commit(head: { commit: string; tree: string }, files: RepoFile[], message: string): Promise<string> {
      const entries = [];
      for (const f of files) {
        if (f.encoding === "base64") {
          const blob = await ok<{ sha: string }>(await call("POST", "/git/blobs", { content: f.content, encoding: "base64" }), `uploading ${f.path}`);
          entries.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
        } else {
          entries.push({ path: f.path, mode: "100644", type: "blob", content: f.content });
        }
      }
      const tree = await ok<{ sha: string }>(await call("POST", "/git/trees", { base_tree: head.tree, tree: entries }), "writing the file tree");
      const commit = await ok<{ sha: string }>(await call("POST", "/git/commits", { message, tree: tree.sha, parents: [head.commit] }), "creating the commit");
      return commit.sha;
    },

    /** Fast-forwards the branch; false when it moved underneath us. */
    async moveBranch(branch: string, sha: string): Promise<boolean> {
      const res = await call("PATCH", `/git/refs/heads/${branch}`, { sha, force: false });
      if (res.status === 422) return false;
      await ok(res, `updating branch ${branch}`);
      return true;
    },
  };
}
