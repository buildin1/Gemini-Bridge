// 发布版本解析与比较工具：支持标准 SemVer 与 `-fork.<N>` 衍生修订号
// 排序规则：0.2.3-beta.1 < 0.2.3 < 0.2.3-fork.1 < 0.2.3-fork.2 < 0.2.3-fork.10 < 0.2.4

export function normalizeReleaseVersion(raw) {
  return String(raw ?? "").trim().replace(/^v/i, "");
}

export function parseReleaseVersion(raw) {
  const cleaned = normalizeReleaseVersion(raw);
  const m = cleaned.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?/);
  if (!m) return null;

  let pre = m[4] || "";
  let fork = 0;

  if (pre) {
    // 匹配纯 fork 后缀（如 fork.6 / fork6 / fork）或预发布后附带 fork（如 beta.1-fork.2）
    const forkOnly = pre.match(/^fork(?:\.?(\d+))?$/i);
    if (forkOnly) {
      fork = forkOnly[1] ? Number(forkOnly[1]) : 1;
      pre = "";
    } else {
      const preWithFork = pre.match(/^(.+)-fork(?:\.?(\d+))?$/i);
      if (preWithFork) {
        pre = preWithFork[1];
        fork = preWithFork[2] ? Number(preWithFork[2]) : 1;
      }
    }
  }

  return {
    major: Number(m[1] || 0),
    minor: Number(m[2] || 0),
    patch: Number(m[3] || 0),
    pre,
    fork,
  };
}

function comparePrerelease(a, b) {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const pa = a.split(".");
  const pb = b.split(".");
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const ia = pa[i];
    const ib = pb[i];
    if (ia === undefined) return -1;
    if (ib === undefined) return 1;
    if (ia === ib) continue;
    const na = /^\d+$/.test(ia);
    const nb = /^\d+$/.test(ib);
    if (na && nb) {
      const diff = Number(ia) - Number(ib);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    } else if (na !== nb) {
      return na ? -1 : 1;
    } else {
      return ia > ib ? 1 : -1;
    }
  }
  return 0;
}

export function compareReleaseVersion(a, b) {
  const pa = parseReleaseVersion(a);
  const pb = parseReleaseVersion(b);
  if (!pa || !pb) return 0;

  for (const key of ["major", "minor", "patch"]) {
    if (pa[key] !== pb[key]) return pa[key] > pb[key] ? 1 : -1;
  }

  const preCmp = comparePrerelease(pa.pre, pb.pre);
  if (preCmp !== 0) return preCmp;

  if (pa.fork !== pb.fork) return pa.fork > pb.fork ? 1 : -1;
  return 0;
}
