import { avatarUidUrl, avatarUrl, coverUrl, modeLabel } from "./formatters";
import { URLS } from "../lib/urls";
import type { RespWikiTemplate } from "../network/api";
import {
  sanitizeUrl,
  sanitizeCssUrl,
  sanitizeRenderedHtml,
  type WikiTemplate,
} from "./wiki";

type TranslateFn = (
  key: string,
  vars?: Record<string, string | number>
) => string;

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

type Loose = Record<string, unknown>;
const asObj = (v: unknown): Loose =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Loose) : {};
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const s = (v: unknown, fb = ""): string =>
  v === undefined || v === null || v === "" ? fb : String(v);
const n2 = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const field = (d: Loose, p: Record<string, string>, key: string): string => {
  const dv = d[key];
  return dv === undefined || dv === null || dv === "" ? p[key] ?? "" : String(dv);
};

const cssUrl = (v: string) => sanitizeCssUrl(v);
const chartLink = (id: string) => sanitizeUrl(URLS.chartPage(id));
const userLink = (uid: string) => sanitizeUrl(URLS.user(uid));

const avatarImg = (uid: string, username: string, avatar?: string, className = ""): string => {
  if (!uid) return "";
  const src = avatar && avatar.length ? avatarUrl(avatar, uid) : avatarUidUrl(n2(uid));
  const cls = className ? ` class="${className}"` : "";
  return `<img${cls} src="${sanitizeUrl(src)}" alt="${escapeHtml(username)}"/>`;
};

const buildTemplateHtml = (
  t: TranslateFn,
  tmpl: WikiTemplate,
  resp: RespWikiTemplate
): string => {
  const n = tmpl.name.replace(/^_/, "");
  const p = tmpl.params;
  const obj: Loose = asObj(resp.data);
  const arr: unknown[] = Array.isArray(resp.data) ? resp.data : [];
  const g = (key: string) => field(obj, p, key);

  const chart = () => {
    const pickId = (...vals: (string | undefined)[]) =>
      vals.find((v) => v !== undefined && v !== "" && n2(v) > 0) ?? "";
    const id =
      pickId(g("id"), g("cid"), g("chart_id")) ||
      pickId(p.id, p.cid, p.chart_id);
    return {
      id,
      title: g("title"),
      version: g("version"),
      cover: g("cover"),
      mode: n2(obj.mode ?? p.mode),
      finish: Boolean(obj.finish) || p.finish === "1" || p.finish === "true",
      condition: g("condition"),
      description: g("description"),
    };
  };

  // 直接沿用 SongPage 的 .song-chart-card 结构（同名同类，不另写一套样式）。
  const eventChartCard = (searchText: boolean, fallbackCover: boolean): string => {
    const c = chart();
    const coverRaw = c.cover ? coverUrl(c.cover) : fallbackCover ? "/static/img/cover.png" : "";
    const coverImg = coverRaw
      ? `<img class="avatar-img avatar-xs" src="${sanitizeUrl(coverRaw)}" width="24" height="24" alt=""/>`
      : "";
    const modePill = `<span class="pill-tag"><img class="mode-icon" src="/static/img/mode/mode-${c.mode}.svg" width="12" height="12" alt=""/>${escapeHtml(
      modeLabel(c.mode)
    )}</span>`;
    const statusPill = c.finish ? `<span class="pill-tag is-ink">Complete</span>` : "";
    const footText = searchText ? "Search in game to download" : "In-game chart";
    return `<div class="g_tmpl_event song-chart-card"><div class="song-chart-head"><strong class="song-chart-title">${escapeHtml(
      c.title
    )}-${escapeHtml(
      c.version
    )}</strong><div style="display: flex; gap: 6px; flex: none">${modePill}${statusPill}</div></div><div class="song-chart-foot"><span class="song-creator-inline">${coverImg}<span class="song-creator-name">${footText}</span></span><span class="num" style="flex:none">c${escapeHtml(
      c.id
    )}</span></div></div>`;
  };

  if (n === "action") {
    return `<a href="${sanitizeUrl(g("link") || "#")}" class="g_round g_action">${escapeHtml(
      g("title")
    )}</a>`;
  }

  if (n === "achieve") {
    const uid = n2(obj.uid);
    if (uid <= 1) {
      return `<div class="g_tmpl_login">Please login to view the content</div>`;
    }
    return `<a href="/accounts/user/achieve/${uid}" class="g_round g_action">${escapeHtml(
      g("title")
    )}</a>`;
  }

  if (n === "activity") {
    const c = chart();
    const conds = c.condition.split("|").map((x) => x.trim()).filter(Boolean);
    const condHtml = conds.length
      ? conds.map((x) => `<p class="cond">${escapeHtml(x)}</p>`).join("")
      : `<p class="cond">N/A</p>`;
    const desc = c.description
      ? `<p class="desc">${escapeHtml(c.description)}</p>`
      : "";
    return `<div class="g_tmpl_activity"><a href="${chartLink(
      c.id
    )}"><div class="g_cover" style="background-image:url(${cssUrl(
      coverUrl(c.cover)
    )})"></div><div class="right"><p class="textfix">${escapeHtml(
      c.title
    )}</p><p class="sub textfix">${escapeHtml(
      c.version
    )}</p><p class="goal">Goal:</p>${condHtml}${desc}</div></a></div>`;
  }

  if (n === "chart") {
    const c = chart();
    return `<div class="g_tmpl_activity"><a href="${chartLink(
      c.id
    )}"><div class="g_cover" style="background-image:url(${cssUrl(
      coverUrl(c.cover)
    )})"></div><div class="right"><p class="textfix">${escapeHtml(
      c.title
    )}</p><p class="sub textfix">${escapeHtml(
      c.version
    )}</p><p class="goal"></p><p>Search c${escapeHtml(
      c.id
    )} in game to download</p></div></a></div>`;
  }

  if (n === "event") {
    return eventChartCard(true, false);
  }

  if (n === "event_chart") {
    return eventChartCard(false, true);
  }

  if (n === "event3") {
    const total = n2(obj.total ?? p.total);
    const items = asArr(obj.items ?? obj.list ?? p.items);
    const lis = items
      .map((it) => {
        const o = asObj(it);
        const cid = s(o.cid ?? o.chart_id ?? o.id);
        const title = s(o.title ?? o.name);
        const point = s(o.point ?? o.score ?? 0);
        return `<li><span class="textfix" style="width:180px;"><a href="${chartLink(
          cid
        )}">${escapeHtml(title)}</a></span><span style="width: 80px">${escapeHtml(
          point
        )}</span></li>`;
      })
      .join("");
    const listHtml =
      total > 0
        ? `<div class="list_head"><span style="width:180px;">Chart</span><span style="width: 80px">Point</span></div><ul class="list">${lis}</ul>`
        : "";
    return `<div class="g_normallist"><div>Current: ${total} point(s)</div>${listHtml}</div>`;
  }

  if (n === "eventsum") {
    const items = arr.length ? arr : asArr(obj.list ?? obj.items);
    const totals = items.map((it) => {
      const o = asObj(it);
      return n2(o.total ?? o.score ?? 0);
    });
    const max = Math.max(1, ...totals);
    const rows = items
      .map((it, i) => {
        const o = asObj(it);
        const uid = s(o.uid ?? o.user ?? o.id);
        const username = s(o.username ?? o.name);
        const total = totals[i];
        const rank = i + 1;
        const top = rank <= 3;
        const circle = `<span class="rank-circle${top ? " is-top is-podium" : ""}">${rank}</span>`;
        const player = `<div class="table-player-cell">${avatarImg(
          uid,
          username,
          s(o.avatar),
          "avatar-img avatar-sm"
        )}<a class="rank-player-name${top ? " is-top3" : ""}" href="${userLink(
          uid
        )}">${escapeHtml(username)}</a></div>`;
        const bar = `<div class="ranking-bar-track" aria-hidden="true"><div class="ranking-bar-fill" style="inline-size: ${Math.round(
          (total / max) * 100
        )}%"></div></div>`;
        return `<div class="rank-row event-rank-row${
          top ? " is-top3" : ""
        }"><div class="event-rank-main"><div class="rank-cell-col">${circle}</div><div class="rank-cell-col">${player}</div><div class="rank-cell-col event-rank-bar-col">${bar}</div><div class="rank-cell-col"><span class="table-score-val num">${escapeHtml(
          s(o.total ?? o.score ?? 0)
        )}</span></div></div></div>`;
      })
      .join("");
    return `<div class="rank-board rank-board-event score_area"><div class="rank-board-body stagger-rows">${rows}</div></div>`;
  }

  if (n === "first") {
    const logoSrc = sanitizeUrl(`/static/img/${g("pic")}`);
    const time = g("time");
    const ru = obj.user ?? p.user ?? obj.uid ?? p.uid ?? obj.id ?? p.id;
    let uid = "";
    let username = "";
    let avatar = "";
    if (ru && typeof ru === "object") {
      const u = asObj(ru);
      uid = s(u.uid ?? u.id);
      username = s(u.username ?? u.name ?? obj.username ?? p.username);
      avatar = s(u.avatar);
    } else if (ru) {
      uid = s(ru);
      username = s(obj.username ?? p.username);
    }
    const body =
      uid || username
        ? `<span class="avatar">${avatarImg(
            uid,
            username,
            avatar
          )}</span><div class="right"><a href="${userLink(
            uid
          )}">${escapeHtml(username)}</a><p>${escapeHtml(time)}</p></div>`
        : `<div class="empty">Empty</div>`;
    return `<div class="g_tmpl_first g_rblock"><img class="logo" src="${logoSrc}"/>${body}</div>`;
  }

  if (n === "grouplist") {
    const users = asArr(obj.users ?? obj.list ?? p.users);
    const cards = users
      .map((it) => {
        const u = asObj(it);
        const uid = s(u.uid ?? u.id);
        if (!uid || n2(uid) <= 0) return "";
        const username = s(u.username ?? u.name);
        return `<div class="g_tmpl_user"><span class="avatar">${avatarImg(
          uid,
          username,
          s(u.avatar)
        )}</span><a class="textfix" href="${userLink(
          uid
        )}">Mail:${escapeHtml(username)}</a></div>`;
      })
      .join("");
    return `<div class="g_tmpl_grouplist">${cards}</div>`;
  }

  if (n === "level") {
    const levels = asArr(obj.levels ?? obj.list ?? p.levels);
    const lis = levels
      .map((it) => {
        let a = "";
        let b = "";
        if (Array.isArray(it)) {
          a = s(it[0]);
          b = s(it[1]);
        } else {
          const o = asObj(it);
          a = s(o.level ?? o[0] ?? o.name);
          b = s(o.count ?? o.charts ?? o[1]);
        }
        return `<li><span class="" style="width:100px;">${escapeHtml(
          a
        )}</span><span style="width:100px">${escapeHtml(b)}</span></li>`;
      })
      .join("");
    return `<div class="g_normallist"><div class="list_head"><span style="width: 100px;">Level</span><span style="width: 100px">Charts</span></div><ul class="list">${lis}</ul></div>`;
  }

  if (n === "login") {
    return `<div class="g_tmpl_login">Please login to view the content</div>`;
  }

  if (n === "user") {
    const uid = g("uid") || g("id");
    if (!uid || n2(uid) <= 0) return ""; // 无业务 uid 时不渲染空卡片
    const username = g("username");
    return `<div class="g_tmpl_user"><span class="avatar">${avatarImg(
      uid,
      username,
      s(obj.avatar)
    )}</span><a class="textfix" href="${userLink(uid)}">${escapeHtml(
      username
    )}</a></div>`;
  }

  if (n === "vote") {
    const eid = g("eid");
    const choice = g("choice") || "1";
    const voted = obj.voted === true || p.voted === "1" || p.voted === "true";
    return `<a href="#" class="g_round g_tmpl_vote${
      voted ? " g_tmpl_voted" : ""
    }" data-eid="${escapeHtml(eid)}" data-choice="${escapeHtml(choice)}">${
      voted ? t("Voted") : t("Vote")
    }</a>`;
  }

  if (n === "voted") {
    const records = asArr(obj.records ?? obj.list ?? p.records);
    const rows = records
      .map((it) => {
        const r = asObj(it);
        const choice = s(r.choice);
        const percent = n2(r.percent);
        const count = s(r.voted ?? r.count);
        return `<div><span>${escapeHtml(
          choice
        )}</span><i style="width:${percent * 3}px"></i>${escapeHtml(count)}</div>`;
      })
      .join("");
    return `<div class="g_tmpl_votedlist">${rows}</div>`;
  }

  return `<div class="g_tmpl_login">${escapeHtml(
    t("wiki.template.unknown")
  )}</div>`;
};

export const renderTemplateHtml = (
  t: TranslateFn,
  tmpl: WikiTemplate,
  resp: RespWikiTemplate
): string => sanitizeRenderedHtml(buildTemplateHtml(t, tmpl, resp));

// 连续的活动谱面卡片复用 SongPage 的 .beatmap-grid（两列），不改卡片内部结构。
const wrapTemplateCardGrids = (html: string): string =>
  html.replace(
    /((?:<div class="g_tmpl_event song-chart-card">[\s\S]*?<\/div><\/div>\s*){2,})/g,
    (block) => `<div class="beatmap-grid stagger-list">${block.trim()}</div>`
  );

export const applyTemplateHtml = (
  html: string,
  templateBlocks: Array<string | undefined>
): string => {
  if (!templateBlocks.length) return html;
  return wrapTemplateCardGrids(html.replace(
    /<div class="wiki-template-placeholder"([^>]*)>[\s\S]*?<\/div>/g,
    (_match, attrs: string) => {
      const m = /data-template-idx="(\d+)"/.exec(attrs);
      if (!m) return "";
      return templateBlocks[Number(m[1])] ?? "";
    }
  ));
};
