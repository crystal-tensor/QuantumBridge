import { domains, directions } from "../framework/data.js";
import { resources, engineeringReviewDownload, resourceHref } from "../framework/resources.js?observer=20261119-review";
import { statuses, statusNames, countStatuses, filterRows, aggregate, isStale, verificationWindow, currentVerification, pendingIntegration, approvedMigrations, abnormalObservations, originalChildFollowup, decodeDataset, restoreManifest, fullContractReview, functionEvidenceFilename, frozenStrictCount, contractTotals, matchesContractSummary } from "./model.js?manifest=contract-summary-20261220";
import { verifiedJSON, verifiedEvidence } from "./transport.js?http=range-budget-20261217";
import { snapshotDownload } from "./snapshot-download.js?observer=bundle-20261205";
import { scheduleIconLibrary } from "../icon-library.js";
import { restoreMigrationPool } from "./migration-pool.js?observer=delivery-20261123";
import { archiveDescriptor } from "./history.js?observer=delivery-20261123";
import { historyIndexReference, historyIndexSpanFormat, restoreHistoryIndex } from "./history-index.js?observer=spans-20261127";

const root = document.querySelector("#engineering-app");
const params = new URLSearchParams(location.search);
const pageUpdatedAt = document.querySelector('meta[name="engineering-page-updated-at"]')?.content;
const observedAcceptance = publishedAcceptance();
const state = { en: params.get("lang") === "en", tab: params.has("domain") ? "domains" : "overview", dataset: "target", query: "", family: "", module: "", status: "", kind: "", hardware: "", page: 0, evidencePage: 0, backlogPage: 0, domain: params.get("domain") || "" };
let manifest, history = null, historyTransport, archiveInfo, datasets = {};
let evidencePromise, viewGeneration = 0;
let snapshotDownloadInfo;
let legacyRecoveryInfo;
const runtimeDetails = new Map();
const datasetPromises = new Map();
let targetLoadError, historyLoadError;
const register = () => manifest.current_catalog || manifest;
const t = (zh, en) => state.en ? en : zh;
const tr = value => value[state.en ? "en" : "zh-CN"];
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ic = name => `<i data-lucide="${name}" aria-hidden="true"></i>`;
const fmt = n => Number(n).toLocaleString(state.en ? "en" : "zh-CN");
const date = value => new Date(value).toLocaleString(state.en ? "en-GB" : "zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
const badge = status => `<span class="status ${status}"><b></b>${statusNames[status][state.en ? 1 : 0]}</span>`;
const icons = () => window.lucide?.createIcons({ attrs: { "stroke-width": 1.6 } });
scheduleIconLibrary(window,document,icons);
const option = (value, label, selected) => `<option value="${esc(value)}" ${value === selected ? "selected" : ""}>${esc(label)}</option>`;
function publishedAcceptance() {
  const note = document.querySelector(".publication-note");
  const summary = note?.querySelector("[data-current-local-native][data-local-source]");
  const recordedAt = note?.querySelector("time[datetime]")?.getAttribute("datetime");
  const link = note?.querySelector("[data-current-acceptance-report][download]");
  let report = link?.getAttribute("href");
  const { currentLocalNative, currentLocalTarget, localSource } = summary?.dataset || {};
  // The historical manifest lists target entries, not current Native contracts.
  const native = Number(currentLocalNative);
  if (!link || !/^\d+$/.test(currentLocalNative || "") || !Number.isSafeInteger(native) ||
      !/^[a-f0-9]{64}$/.test(localSource || "") || !Number.isFinite(Date.parse(recordedAt)) ||
      (report !== null && !/^\.\/src\/progress\/data\/core-update-[a-z0-9-]+\.json(?:\.gz)?$/.test(report))) return null;
  const data = note.querySelector("script[data-contract-history]")?.textContent;
  let totals = null;
  if (data) {
    try {
      const history = JSON.parse(data);
      totals = contractTotals(history, localSource, native);
      if (totals && report === null) {
        const embedded = note.querySelector("script[type='application/json'][data-contract-report]")?.textContent;
        if (!embedded || !matchesContractSummary(JSON.parse(embedded), history, recordedAt, Number(currentLocalTarget))) return null;
        report = URL.createObjectURL(new Blob([embedded], { type: "application/json" }));
        link.href = report;
        link.hidden = false;
      }
    } catch {
      // An invalid archive cannot replace the independent current-source count.
    }
    const download = note.querySelector("[data-contract-ids]");
    if (totals && download) {
      download.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
      download.hidden = false;
    }
  }
  return report ? { native, source: localSource, recordedAt, report, totals } : null;
}
function acceptanceMetric() {
  const label = t("已按完整合同验收", "Full-contract accepted");
  if (!observedAcceptance) return `<div data-overview-acceptance><small>${label}</small><strong>--</strong><span>${t("当前验收摘要不可用", "Current acceptance summary unavailable")}</span></div>`;
  const { native, source, recordedAt, report, totals } = observedAcceptance;
  const stale = isStale(recordedAt);
  if (totals) {
    const title = t("累计完整验收（跨版本去重）", "Accepted across versions (distinct)");
    const split = t(`当前版本 ${fmt(native)} · 仅历史版本 ${fmt(totals.historicalOnly)}`,
      `Current ${fmt(native)} · Earlier only ${fmt(totals.historicalOnly)}`);
    return `<div data-overview-acceptance data-acceptance-source="${esc(source)}" data-stale="${stale}">
      <small>${title}</small><strong data-cumulative-count>${fmt(totals.cumulative)}</strong>
      <span data-current-count="${native}">${split}</span>
      <span><a href="${esc(report)}" title="${esc(date(recordedAt))}" download="${report.startsWith("blob:") ? "quantumbridge-acceptance.json" : ""}">${stale ? t("验收摘要已过期", "Stale summary") : t("验收摘要", "Summary")}</a></span></div>`;
  }
  const note = stale ? t("本地冻结合同 · 摘要已过期", "Local frozen contracts · stale summary") : t("本地冻结合同", "Local frozen contracts");
  return `<div data-overview-acceptance data-acceptance-source="${esc(source)}" data-stale="${stale}"><small>${label}</small><strong>${fmt(native)}</strong><span><a href="${esc(report)}" title="${esc(date(recordedAt))}" download>${note}</a></span></div>`;
}
function fullSnapshotLink() {
  snapshotDownloadInfo ??= manifest.deferred_evidence?.snapshot_download;
  const download = snapshotDownloadInfo && snapshotDownload(snapshotDownloadInfo);
  return download ? `<a data-full-snapshot href="./src/progress/data/${esc(download.file)}" download>${ic("download")}${t("完整清单恢复配方", "Complete snapshot recipe")}</a><a data-snapshot-restore href="./downloads/restore-engineering-snapshot.py" download>${ic("download")}${t("清单恢复工具", "Snapshot restoration tool")}</a>` :
    `<a data-full-snapshot href="./src/progress/data/manifest.json.gz" download>${ic("download")}${t("完整证据清单", "Complete evidence register")} (JSON.gz)</a>`;
}
function legacyRecoveryLink() {
  legacyRecoveryInfo ??= manifest.deferred_evidence?.legacy_snapshot_recovery;
  const value = legacyRecoveryInfo;
  if (!value) return "";
  if (!/^[0-9a-f]{64}$/.test(value.sha256 || "") || value.file !== `snapshot-recovery-${value.sha256}.json`) throw Error("Invalid legacy recovery download");
  return `<a data-legacy-snapshot-recovery href="./src/progress/data/${esc(value.file)}" download>${ic("download")}${t("旧单文件下载恢复配方", "Former single-file recovery recipe")}</a>`;
}
const reason = row => ({ explicit_stub: t("源码中存在明确的空实现或拒绝路径，待逐合同审核。", "Explicit empty/refusal path; contract review required."), six_gate_batch_strict_failures: t("六类门批次仍有严格失败；当前源码与历史测试不同，尚未完成验收。", "Six-gate batch has strict failures; current source differs from historical tests."), historical_export_inventory: t("历史公共导出清单；名称或可导入不等于 Native 实现。", "Historical exported name, not evidence of Native implementation."), contract_review_pending: t("已列入候选清单，尚未完成逐函数合同、对应关系与当前证据审核。", "Candidate inventoried; function contract, Native mapping and current evidence are not reviewed."), reviewed_contract: t("已按源码指纹登记合同审查。", "Contract review recorded for this source fingerprint.") }[row.reason] || row.reason);

async function json(url) {
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${response.status}: ${url}`);
  return String(url).endsWith(".gz") ? new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).json() : response.json();
}
async function verifiedDataset(descriptor) {
  return decodeDataset(await verifiedJSON(new URL(`./data/${descriptor.file}`, import.meta.url), descriptor));
}
async function loadEvidence() {
  if (!manifest.deferred_evidence) return;
  if (!evidencePromise) {
    const bootstrap = manifest, descriptor = bootstrap.deferred_evidence;
    snapshotDownloadInfo ??= descriptor.snapshot_download;
    legacyRecoveryInfo ??= descriptor.legacy_snapshot_recovery;
    evidencePromise = verifiedEvidence(new URL(`./data/${descriptor.file}`, import.meta.url), descriptor)
      .then(async payload => { manifest = await restoreMigrationPool(restoreManifest(bootstrap, payload)); })
      .catch(error => { evidencePromise = undefined; throw error; });
  }
  return evidencePromise;
}
async function loadDataset(id) {
  if (datasets[id]) return datasets[id];
  if (!datasetPromises.has(id)) {
    const descriptor = register().datasets.find(x => x.id === id) || manifest.datasets.find(x => x.id === id);
    datasetPromises.set(id, verifiedDataset(descriptor.browser || descriptor)
      .then(rows => { datasets[id] = rows; return rows; })
      .finally(() => datasetPromises.delete(id)));
  }
  return datasetPromises.get(id);
}
function bars(counts, total) {
  return `<div class="stack" role="img" aria-label="${esc(statuses.map(s => `${statusNames[s][state.en ? 1 : 0]} ${counts[s] || 0}`).join(", "))}">${statuses.map(s => `<span class="${s}" style="width:${total ? (counts[s] || 0) / total * 100 : 0}%" title="${statusNames[s][state.en ? 1 : 0]}: ${counts[s] || 0}"></span>`).join("")}</div>`;
}
function moduleRows() {
  if (!datasets.target) return targetLoadError ? `<p role="alert">${esc(targetLoadError)}</p>` :
    `<p class="loading" role="status">${t("正在读取模块清单…", "Loading module register…")}</p>`;
  const groups = aggregate(datasets.target);
  const present = new Set(groups.map(g => g.name));
  const pending = [...new Set(register().profiles.flatMap(p => p.packages.map(x => x.name)))].filter(name => !present.has(name)).sort();
  const registered = groups.map(g => `<button class="module-row" data-family="${esc(g.name)}"><code>${esc(g.name)}</code>${bars(g.counts, g.total)}<span>${fmt(g.total)}</span>${ic("chevron-right")}</button>`);
  const unresolved = pending.map(name => `<button class="module-row" data-tab="plan" title="${t("函数分母尚待清点，仍在完整目标范围内", "Function census pending; remains in full scope")}"><code>${esc(name)}</code><div class="pending-bar" aria-label="${t("函数分母未知", "Function denominator unknown")}"></div><span>${t("待清点", "TBD")}</span>${ic("chevron-right")}</button>`);
  return registered.concat(unresolved).join("");
}
function publicationClock() {
  const updated = Number.isFinite(Date.parse(pageUpdatedAt))
    ? `<time data-page-updated-at datetime="${esc(pageUpdatedAt)}">${date(pageUpdatedAt)}</time>`
    : t("未登记", "Not recorded");
  return `<span class="page-update">${ic("clock")}${t("工程页更新时间（北京时间）", "Page updated (Beijing time)")} ${updated}</span>`;
}
function shell() {
  const collectedAt = register().generated_at;
  const stale = isStale(collectedAt);
  document.documentElement.lang = state.en ? "en" : "zh-CN";
  document.title = t("QuantumBridge · 工程进展", "QuantumBridge · Engineering progress");
  root.setAttribute("aria-busy", "false");
  root.innerHTML = `<a class="skip" href="#content">${t("跳到工程清单", "Skip to inventory")}</a>
  <header class="topbar"><a class="identity" href="./framework.html${state.en ? "?lang=en" : ""}"><img src="./assets/xianggan-logo.jpg" width="118" height="40" alt="相干(北京)科技有限公司"><span>QuantumBridge<small>${t("工程验收 / 相干(北京)科技有限公司", "Engineering acceptance / Xianggan (Beijing)")}</small></span></a><div class="toplinks"><a href="./framework.html">${ic("arrow-left")}${t("项目首页", "Home")}</a><a href="./ecosystem.html">${t("生态", "Ecosystem")}</a><button data-lang title="${t("Switch to English", "切换中文")}" aria-label="${t("Switch to English", "切换中文")}">${state.en ? "中文" : "EN"}</button></div></header>
  <main id="content"><div class="heading"><div><div class="eyebrow">ENGINEERING / ACCEPTANCE REGISTER</div><h1>${t("工程进展", "Engineering progress")}</h1><p>${t("核心库融合优先。每个函数，以合同和证据验收。", "Core-library fusion first. Function-level contracts and evidence.")}</p></div><div class="case-links"><a class="download" href="./downloads/quantumbridge-six-month-goal.txt" download>${ic("download")}${t("六个月 /goal 提示词", "Six-month /goal prompt")}</a><a class="download" data-first-week-review href="${esc(resourceHref(engineeringReviewDownload))}" download>${ic("download")}${esc(tr(engineeringReviewDownload.title))}</a></div></div>
  <div class="snapshot">${publicationClock()}<span class="register-evidence">${t("完整清单采集时间", "Full register collected")} <time data-register-collected-at datetime="${esc(collectedAt)}">${date(collectedAt)}</time>${stale ? `<span class="stale">${t("已过期", "Stale")}</span>` : ""}</span><span>${t("更新目标", "Refresh target")} 12h</span><span>${t("截止", "Deadline")} 2027-05-11</span><span>${t("核心执行", "Core execution")}: ${manifest.core_execution === "active" ? t("执行中", "Active") : t("等待新目标启动", "Awaiting new goal")}</span></div>
  <div class="notice">${ic("shield-alert")}<p>${t("验收分母尚未封闭，不显示虚假完成率。源码存在 ≠ 完整实现；历史通过 ≠ 当前源码通过。此页面是公开工程快照，不是完整兼容或真机认证。", "The acceptance denominator is not closed: no fabricated completion percentage. Source presence is not full implementation; historical passes do not certify current source. This public snapshot is not a parity or hardware certificate.")}</p></div>
  <nav class="tabs" aria-label="${t("工程视图", "Engineering views")}">${[["overview", "总览", "Overview"], ["functions", "函数清单", "Functions"], ["domains", "4 类 / 19 方向", "4 domains / 19 directions"], ["evidence", "测试与真机", "Tests & hardware"], ["plan", "六个月验收计划", "Six-month plan"]].map(([id, zh, en]) => `<button data-tab="${id}" aria-pressed="${state.tab === id}">${t(zh, en)}</button>`).join("")}</nav><section id="view"></section></main>
  <footer><span>QuantumBridge · ${t("公开观察页，隐藏入口不是访问控制。", "Public observability. A subtle entrance is not access control.")}</span><a href="./framework.html">${t("返回项目首页", "Return home")}</a></footer><dialog id="detail" aria-labelledby="detail-title"></dialog>`;
  renderView();
}
function historicalArchiveView() {
  if (!archiveInfo) return "";
  return `<section class="band" id="historical-archive"><h2>${t("历史证据存档", "Historical evidence archive")}</h2><p class="muted">${t("无损传输存档，原采集日期与失败记录保留；恢复不等于新验证，也不增加函数验收。", "Lossless transport archive. Original collection dates and failures remain; restoration is not new verification or function acceptance.")}</p><div class="case-links"><a data-history-catalog href="./src/progress/data/${esc(archiveInfo.file)}" download>${ic("download")}${t("历史快照目录", "Historical snapshot catalog")}</a><a data-history-restore href="./downloads/restore-engineering-history.py" download>${ic("download")}${t("精确恢复工具", "Exact restoration tool")}</a><a data-snapshot-transport href="./src/progress/data/manifest-transport.json" download>${ic("download")}${t("快照编码收据", "Snapshot encoding receipt")}</a>${legacyRecoveryLink()}</div></section>`;
}
function overview() {
  const current = register();
  const target = current.datasets.find(x => x.id === "target");
  const backlogCount = manifest.strict_backlog?.length ?? manifest.strict_backlog_count;
  return `<section class="metrics"><div><small>${t("目标 API 候选项", "Target API candidates")}</small><strong>${fmt(target.count)}</strong><span>${t("含类、方法与历史导出；待审计去重", "Classes, methods & exports; audit pending")}</span></div><div><small>${t("Native 定义项", "Native definitions")}</small><strong>${fmt(current.datasets.find(x => x.id === "native").count)}</strong><span>${current.source.python_files} ${t("个 Python 文件（含内部帮助函数）", "Python files (includes internal helpers)")}</span></div>${acceptanceMetric()}<div><small>${t("交付硬截止", "Delivery deadline")}</small><strong class="deadline">2027-05-11</strong><span>${t("六个月计划约束，非完成保证", "Six-month constraint, not a guarantee")}</span></div></section>
  <section class="band" ${manifest.current_catalog ? "data-current-module-register" : "data-historical-module-register"}><div class="section-heading"><h2>${manifest.current_catalog ? t("目标模块验收分布", "Target-module acceptance") : t("目标模块验收分布（历史快照）", "Target-module acceptance (historical snapshot)")}</h2><button data-tab="functions">${t("查看逐函数清单", "Open function register")}${ic("arrow-up-right")}</button></div><p class="muted">${t(`采集于 ${date(current.generated_at)}，记录 ${fmt(target.status_counts.implemented || 0)} 条与清单来源匹配的已验收目标入口。此数不是当前 Native 合同数。`, `Collected ${date(current.generated_at)} with ${fmt(target.status_counts.implemented || 0)} source-matched accepted target entries. This is not the current Native contract count.`)}</p><div class="legend">${statuses.map(s => badge(s)).join("")}</div><div class="module-bars">${moduleRows()}</div></section>
  <section class="band split"><div><h2>${t("当前阻塞与下一步", "Blockers & next acceptance")}</h2><ol class="blockers"><li>${t(`严格失败台账已登记 ${backlogCount} 项；局部通过不是最终修复验收，详见“测试与真机”。`, `Strict backlog: ${backlogCount} cases; a selected pass is not final resolution. See Tests & hardware.`)}</li><li>${t("TensorFlow 缓存图导数边界正在修复；原始失败、混合求导与资源门禁分别保留，不掩盖失败。", "TensorFlow cached derivative boundaries are under repair; original failures, mixed AD and resource gates remain separately visible.")}</li><li>${t("公共 API 别名、继承方法、动态扩展与 Native 对应关系尚未完成逐函数审核。", "Public aliases, inherited methods, dynamic extensions and Native mappings need per-function audit.")}</li><li>${t("首先封闭验收清单并修复严格失败，然后按模块推进；Studio 最后。", "Close the acceptance register and fix strict failures first, then advance modules. Studio last.")}</li></ol></div><div><h2>${t("快照身份", "Snapshot identity")}</h2><dl><dt>HEAD</dt><dd><code>${current.source.head}</code></dd><dt>${t("源码指纹", "Source fingerprint")}</dt><dd><code>${current.source.fingerprint}</code></dd><dt>${t("工作区", "Working tree")}</dt><dd>${t(current.source.dirty ? "存在未提交核心修改；不等于远端 main" : "核心源码已提交", current.source.dirty ? "Uncommitted core changes; not remote main" : "Core source committed")}</dd><dt>${t("解析错误", "Parse errors")}</dt><dd>${current.source.parse_errors.length}</dd><dt>${t("历史快照", "Prior snapshots")}</dt><dd>${history ? fmt(history.length) : historyLoadError ? t("读取失败", "Unavailable") : t("待读取", "Pending")}</dd></dl></div></section>`;
}
function functionView() {
  const rows = datasets[state.dataset];
  const families = [...new Set(rows.map(x => x.family))].sort();
  const modules = [...new Set(rows.filter(x => !state.family || x.family === state.family).map(x => x.module))].sort();
  const filtered = filterRows(rows, state);
  const pages = Math.max(1, Math.ceil(filtered.length / 50));
  state.page = Math.min(state.page, pages - 1);
  const page = filtered.slice(state.page * 50, state.page * 50 + 50);
  const counts = countStatuses(filtered);
  return `<div class="register-controls"><div class="segmented">${[["target", "目标 API", "Target API"], ["runtime", "导出与继承", "Exports & MRO"], ["native", "Native 源码", "Native source"]].map(([id, zh, en]) => `<button data-dataset="${id}" aria-pressed="${state.dataset === id}">${t(zh, en)}</button>`).join("")}</div><label class="search">${ic("search")}<input id="query" type="search" value="${esc(state.query)}" placeholder="${t("搜索函数、类、路径…", "Search functions, classes, paths…")}" aria-label="${t("搜索函数", "Search functions")}"></label><button class="icon-button" data-reset title="${t("重置筛选", "Reset filters")}" aria-label="${t("重置筛选", "Reset filters")}">${ic("rotate-ccw")}</button><button class="icon-button" data-csv title="${t("下载筛选清单 CSV", "Download filtered CSV")}" aria-label="${t("下载筛选清单 CSV", "Download filtered CSV")}">${ic("download")}</button></div>
  ${state.dataset === "runtime" ? `<p class="muted">${t("运行时公共导出、别名、属性与继承方法候选。与目标声明清单重叠，不可相加；全部尚未逐合同验收。", "Runtime public exports, aliases, properties and inherited-method candidates. Overlaps the declaration register; do not add counts. No full-contract acceptance yet.")}</p>` : ""}
  <div class="filters"><label>${t("函数库", "Library")}<select data-filter="family">${option("", t("全部函数库", "All libraries"), state.family)}${families.map(x => option(x, x, state.family)).join("")}</select></label><label class="module-filter">${t("模块", "Module")}<select data-filter="module">${option("", t("全部模块", "All modules"), state.module)}${modules.map(x => option(x, x, state.module)).join("")}</select></label><label>${t("实现状态", "Implementation")}<select data-filter="status">${option("", t("全部状态", "All statuses"), state.status)}${statuses.map(x => option(x, statusNames[x][state.en ? 1 : 0], state.status)).join("")}</select></label><label>${t("类型", "Kind")}<select data-filter="kind">${option("", t("全部", "All"), state.kind)}${["class", "function", "method", "callable", "property", "staticmethod", "classmethod"].map(x => option(x, x, state.kind)).join("")}</select></label><label>${t("夸父真机", "Quafu hardware")}<select data-filter="hardware">${option("", t("全部", "All"), state.hardware)}${option("unverified", t("未逐函数验证", "Not function-verified"), state.hardware)}</select></label></div>
  <div class="register-summary"><span>${fmt(filtered.length)} ${t("项 · 函数合同与证据", "items · Function contracts & evidence")}</span>${bars(counts, filtered.length)}</div>
  <div class="table-wrap"><table><thead><tr><th>${t("函数 / 类 / 方法", "Function / class / method")}</th><th>${t("状态", "Status")}</th><th>${t("来源 / 版本", "Origin / version")}</th><th>${t("夸父真机", "Quafu hardware")}</th></tr></thead><tbody>${page.map(row => `<tr><td><button class="name-link" data-detail="${esc(row.id)}">${esc(row.name)}</button><small>${esc(row.kind)}${row.signature ? ` · (${esc(row.signature)})` : ""}</small></td><td>${badge(row.status)}</td><td><small>${esc(row.origin)}<br>${esc((row.profiles || []).join(" / ") || t("当前工作区", "Current workspace"))}</small></td><td><span class="hardware-status">${t("未逐函数验证", "Not function-verified")}</span></td></tr>`).join("") || `<tr><td colspan="4" class="empty">${t("没有匹配项", "No matching entries")}</td></tr>`}</tbody></table></div><div class="pagination"><span>${t("每页", "Per page")} 50</span><div><button data-page="-1" class="icon-button" ${state.page === 0 ? "disabled" : ""} title="${t("上一页", "Previous page")}" aria-label="${t("上一页", "Previous page")}">${ic("chevron-left")}</button><span>${state.page + 1} / ${pages}</span><button data-page="1" class="icon-button" ${state.page + 1 >= pages ? "disabled" : ""} title="${t("下一页", "Next page")}" aria-label="${t("下一页", "Next page")}">${ic("chevron-right")}</button></div></div>`;
}
function domainView() {
  return `<div class="section-heading"><h2>${t("行业交付与案例位置", "Domain deliverables & cases")}</h2><select id="domain" aria-label="${t("应用大类", "Domain")}">${option("", t("全部大类", "All domains"), state.domain)}${domains.map(x => option(x.id, tr(x.name), state.domain)).join("")}</select></div><p class="muted">${t("案例入口已登记，不等于十九个方向的全部业务能力已验收。共享核心函数按模块单独审查，避免重复计数。", "Registered cases do not certify all business capabilities. Shared core functions are reviewed by module, without double counting.")}</p>${domains.filter(x => !state.domain || state.domain === x.id).map(domain => `<section class="band"><h2>${tr(domain.name)}</h2><div class="direction-rows">${directions.filter(x => x.domain === domain.id).map(direction => { const cases = resources.filter(x => x.direction === direction.id); const receipt = manifest.hardware.filter(x => x.direction === direction.id); return `<article><div><h3>${tr(direction.name)}</h3><p>${tr(direction.summary)}</p><div class="case-links">${cases.map(c => `<a href="./examples/${c.domain}/${c.file}">${esc(tr(c.title))}${ic("arrow-up-right")}</a>`).join("")}</div></div><div>${badge("unverified")}<small>${receipt.length ? `${receipt.length} ${t("条实跑收据；业务验收未定", "run receipts; domain acceptance inconclusive")}` : t("暂无本页审计过的真机证据", "No hardware evidence audited here")}</small></div></article>`; }).join("")}</div></section>`).join("")}`;
}
function evidenceView() {
  const verification = manifest.verification || [];
  const window = verificationWindow(verification, state.evidencePage);
  state.evidencePage = window.index;
  const backlog = manifest.strict_backlog || [];
  const backlogWindow = verificationWindow(backlog, state.backlogPage);
  state.backlogPage = backlogWindow.index;
  const labels = { current_failure: t("当前批次失败", "Current batch failure"), selected_batch_pass_only: t("仅选定批次通过，未结项", "Selected batch pass only"), reproduction_pending: t("当前源码待复现", "Current-source reproduction pending") };
  const batches = window.rows.map(run => `<details data-verification-run><summary><strong>${esc(run.name)}</strong> · ${run.passed} PASS / <span class="${run.failed ? "failure" : ""}">${run.failed} FAIL</span> / ${run.skipped} SKIP · ${run.source_match ? t("当前源码匹配", "Current source matched") : t("验证身份不匹配或不完整", "Verification identity mismatched or incomplete")}</summary><dl><dt>${t("证据时间", "Evidence time")}</dt><dd>${date(run.recorded_at)}</dd><dt>${t("环境", "Environment")}</dt><dd><code>${esc(JSON.stringify(run.environment))}</code><br>${run.environment_validation?.verified ? t("工作进程环境回执已核验", "Worker environment receipt verified") : t("历史环境归属未核验", "Historical worker environment unverified")}</dd><dt>${t("源码指纹", "Source fingerprint")}</dt><dd><code>${esc(run.source_fingerprint)}</code></dd><dt>JUnit SHA-256</dt><dd><code>${esc(run.evidence_hash)}</code></dd><dt>${t("导入校验", "Import origin check")}</dt><dd>${run.matching_modules} ${t("个模块", "modules")} · ${run.protected_tests} ${t("个旧测试/帮助文件未改", "inherited test/helper files unchanged")}</dd></dl><ul>${run.cases.filter(x => x.status !== "passed").map(x => `<li><code>${esc(x.id)}</code> · ${esc(x.status)}</li>`).join("")}</ul></details>`).join("");
  const paging = `<div class="pagination"><div class="case-links">${fullSnapshotLink()}</div><div><button class="icon-button" data-evidence-page="-1" ${window.index === 0 ? "disabled" : ""} aria-label="${t("上一批记录", "Previous records")}" title="${t("上一批记录", "Previous records")}">${ic("chevron-left")}</button><span>${window.index + 1} / ${window.pages} · ${fmt(window.total)}</span><button class="icon-button" data-evidence-page="1" ${window.index + 1 >= window.pages ? "disabled" : ""} aria-label="${t("下一批记录", "Next records")}" title="${t("下一批记录", "Next records")}">${ic("chevron-right")}</button></div></div>`;
  const failures = backlogWindow.rows.map(row => `<details data-backlog-record><summary><code>${esc(row.id)}</code><br><span class="${row.status === "current_failure" ? "failure" : "muted"}">${labels[row.status]}</span></summary><p>${t("历史批次", "Historical batches")}: ${esc(row.historical_batches.join(", ") || "none")}</p><ul>${row.observations.map(o => `<li>${esc(o.batch)} / ${esc(o.profile)} · ${esc(o.status)} · ${o.source_match ? t("同源", "Matched") : t("身份未匹配", "Identity unmatched")}</li>`).join("")}</ul>${row.review_note ? `<h3>${t("诊断记录", "Diagnosis")} · <code>${esc(row.review_note.classification)}</code></h3><p>${esc(t(row.review_note.diagnosis_zh || row.review_note.diagnosis, row.review_note.diagnosis))}</p><h3>${t("下一步验证", "Next verification")}</h3><p>${esc(t(row.review_note.next_zh || row.review_note.next, row.review_note.next))}</p>` : ""}${historicalDiagnosisView(row)}</details>`).join("");
  const backlogPaging = `<div class="pagination"><span>${fmt(backlogWindow.total)} ${t("项", "records")}</span><div><button class="icon-button" data-backlog-page="-1" ${backlogWindow.index === 0 ? "disabled" : ""} aria-label="${t("上一页失败记录", "Previous failure records")}" title="${t("上一页失败记录", "Previous failure records")}">${ic("chevron-left")}</button><span>${backlogWindow.index + 1} / ${backlogWindow.pages}</span><button class="icon-button" data-backlog-page="1" ${backlogWindow.index + 1 >= backlogWindow.pages ? "disabled" : ""} aria-label="${t("下一页失败记录", "Next failure records")}" title="${t("下一页失败记录", "Next failure records")}">${ic("chevron-right")}</button></div></div>`;
  return `${currentValidationView()}${testCollectionView()}${processObservationView()}<section class="band" id="verification-batches"><h2>${t("本目标冻结源码验证", "Frozen-source verification for this goal")}</h2><p class="muted">${t("仅验证列出的选定测试，不代表完整函数合同或全套门禁通过。核对源码、导入位置、原测试指纹及真实进程退出码；缺少退出回执的历史批次不算当前验证。", "Selected tests only, not full-contract or full-suite acceptance. Source, imports, test hashes and real process exits are checked; historical batches without exit receipts are not current verification.")}</p>${batches || t("尚无已登记的同源批次。", "No matched batches recorded yet.")}${paging}</section><section class="band"><h2>${t("逐项严格失败台账", "Case-level strict failure backlog")} · ${backlog.length}</h2><p class="muted">${t("历史失败不删除、不算通过；局部通过仍需双环境及完整回归验收。", "Historical failures are retained, not counted as passes; selected passes still require both environments and full regression.")}</p>${failures}${backlogPaging}</section>${historicalEvidenceView()}`;
}
function referenceValidationView() {
  const current=currentVerification(manifest);
  const references=current.batchMatches ? current.references : [];
  if(!references.length)return "";
  const rows=references.map(row=>{
    if(!row.matches && row.proofCount===0){
      const failures=current.batch.current_selected_unique_reference_failures_each_profile?.[row.baseProfile];
      return `<li><code>${esc(row.profile)}</code><br>${t("当前没有身份匹配的参考进程；不显示为零失败或通过。", "No identity-matched reference worker; this is not zero failures or a pass.")}${Number.isSafeInteger(failures)?`<br>${t("上次冻结参考失败", "Previously frozen reference failures")}: <span class="failure">${failures} FAIL</span> · ${date(current.batch.recorded_at)}`:""}</li>`;
    }
    return `<li><code>${esc(row.profile)}</code><br>${row.counts.passed} PASS / <span class="failure">${row.counts.failed} FAIL</span> / ${row.counts.skipped} SKIP · ${row.matches?t("回执与逐项失败身份一致", "Receipts and exact failure identities match"):t("配置身份或范围待核验", "Configuration identity or scope requires verification")}${row.selectedCaseUnion?`<br>${t("当前同源参考用例去重；不是整套 SDK 验收。", "Deduplicated current-source reference cases, not full SDK acceptance.")}`:""}</li>`;
  });
  return `<div id="reference-validation"><h3>${t("独立 SDK 参考配置", "Separate SDK reference configurations")}</h3><ul>${rows.join("")}</ul><p class="muted">${t("独立参考配置的失败不归入 Native 数字，也不豁免。SKIP 包括保留的旧预期失败，均不计为通过；两组都不是完整函数或全套验收。", "Separate reference failures are neither counted as Native failures nor waived. SKIP includes retained expected failures, never passes. Neither population certifies full functions or the complete suite.")}</p></div>`;
}
function currentValidationView() {
  const current = currentVerification(manifest);
  const historical = manifest.goal_execution?.resource_validation;
  const repair = manifest.goal_execution?.ci_primitive_repair;
  const pending = pendingIntegration(manifest);
  if (!current.batchMatches || !repair) {
    const old = current.batch;
    return `<section class="band" id="current-validation"><h2>${t("本地融合验证与远端 CI 分开验收", "Local fusion and remote CI have separate acceptance")}</h2><p><code>${esc(manifest.source.fingerprint)}</code></p><p class="failure">${t("当前源码尚未通过完整集成验收。历史完整合同不会因快照更新自动变为当前通过。", "Full integration is not accepted for this source. A new snapshot does not refresh historical full contracts.")}</p>${pendingIntegrationView(pending)}${old ? `<details id="historical-core"><summary>${t("此前广泛验证：历史源码", "Earlier broad verification: historical source")}</summary><p>${date(old.recorded_at)} · <code>${esc(old.checkpoint)}</code></p><p><code>${esc(old.source_fingerprint)}</code></p></details>` : ""}</section>`;
  }
  const ci = repair.remote_ci;
  const labels = { new: t("新增 Native 回归", "New Native regressions"), reference: t("实际 Qiskit 参考", "Actual Qiskit references"), operators: t("算子目录", "Operator directory"), algorithms: t("算法目录", "Algorithm directory"), inventory: t("安装声明与清单回归", "Installation metadata and census regressions"), "census-reference": t("采集器参考合同", "Collector reference contracts"), "information-native": t("量子信息 Native", "Native quantum information"), "information-qiskit": t("量子信息 Qiskit 参考", "Qiskit quantum-information references"), "prior-reference": t("此前算子参考", "Earlier operator references"), "compat-core": t("公共核心兼容", "Public core compatibility"), qasm: t("QASM 选定回归", "Selected QASM regressions") };
  const rows = current.reports.map(({profile,scope,report,recordedAt,checkpoint}) =>
    `<tr><td><code>${esc(profile)}</code></td><td>${labels[scope] || esc(scope)}<small><code>${esc(checkpoint)}</code><br>${date(recordedAt)}</small></td><td>${report.passed} PASS / <span class="${report.failed ? "failure" : ""}">${report.failed} FAIL</span> / ${report.skipped || 0} SKIP</td></tr>`).join("") || `<tr><td colspan="3">${t("原广泛批次的测试上下文已变化，旧回执不作当前通过。新的局部分组与原失败保留在诊断中，不能相加成全套验收。", "The earlier broad batch has a changed test context and is not a current pass. New scoped groups and original failures remain in diagnostics; do not sum them into full-suite acceptance.")}</td></tr>`;
  let old = historical ? `<details id="historical-validation"><summary>${t("早期资源批次：历史源码", "Earlier resource batch: historical source")}</summary><code>${esc(historical.source_fingerprint)}</code><ul>${historical.profiles.map(row => `<li>${esc(row.profile)}: ${row.passed} PASS / ${row.failed} FAIL / ${row.skipped} SKIP</li>`).join("")}</ul></details>` : "";
  const unadmitted = (current.batch.profiles || []).flatMap(row =>
    (Array.isArray(row.unadmitted_modules) ? row.unadmitted_modules : []).map(name =>
      `<li><code>${esc(row.profile)}</code><br><code>${esc(name)}</code></li>`));
  if (unadmitted.length) old = `<details id="unadmitted-validation"><summary class="failure">${t(`另有 ${unadmitted.length} 个模块进程的证据未获接收`, `Evidence from ${unadmitted.length} additional module workers was not admitted`)}</summary><ul>${unadmitted.join("")}</ul><p>${t("这些进程单独保留，不计入通过、跳过或函数验收。验证守卫拒绝的子进程不能作为数学测试结论。", "These workers remain separate, not passes, skips or function acceptance. A child rejected by the verification guard is not a mathematical test verdict.")}</p></details>`+old;
  old = pendingIntegrationView(pending)+originalChildFollowupView()+old;
  const frozenCount = profile => frozenStrictCount(current.batch, profile);
  const failureCounts = "Native: "+["main","alternate"].map(profile =>
    `${profile}: ${current.reviewMatches ? current.reviewCounts[profile] : frozenCount(profile)}`).join(" / ");
  if(!current.reviewMatches)old=`<p class="failure" data-historical-core-failures>${t("上次冻结严格失败（不是本次重跑）", "Previously frozen strict failures (not re-executed here)")}: ${esc(failureCounts)} · ${date(current.batch.recorded_at)}<br>${t("源码相同也不代表测试上下文相同；输入脚本变化后，旧回执不会自动成为当前通过。", "Matching Native source alone does not match the test context. Changed input scripts do not refresh old receipts into current passes.")}</p>`+old;
  return `<section class="band" id="current-validation"><h2>${t("本地融合验证与远端 CI 分开验收", "Local fusion and remote CI have separate acceptance")}</h2><h3>${t("当前冻结源码的选定验证", "Selected verification of the current frozen source")}</h3><p>${date(current.batch.recorded_at)} · <code>${esc(manifest.source.fingerprint)}</code></p><p><code>${esc(current.batch.changed_entry || current.batch.checkpoint)}</code> · ${current.rows.length} ${t("条同源且环境回执已核验的进程记录", "source-matched worker records with verified environments")}</p><div class="table-wrap"><table><thead><tr><th>${t("环境", "Profile")}</th><th>${t("范围", "Scope")}</th><th>${t("实际结果", "Observed result")}</th></tr></thead><tbody>${rows}</tbody></table></div><p class="failure">${current.reviewMatches ? t(`选定严格失败：${failureCounts}；不是全库失败总数。`, `Selected strict failures: ${failureCounts}; not a whole-library failure total.`) : t("严格失败身份待重新核验。", "Strict-failure identity requires revalidation.")}</p><p>${t("各组存在重叠，不能相加为函数完成数。完整函数合同、全套门禁及真机验收仍未完成；核心修复尚未发布。", "Groups overlap: never add them as completed functions. Full contracts, full-suite and hardware gates remain open; core repairs are not yet published.")}</p>${old}<details id="historical-ci"><summary>${t("历史远端 CI：不认证本地融合代码", "Historical remote CI: not local-fusion acceptance")}</summary><p>${date(ci.observed_at)} · <a href="https://github.com/crystal-tensor/QuantumBridge/actions/runs/${ci.run_id}">GitHub Actions</a> · ${esc(ci.status)} / ${esc(ci.conclusion || "pending")}</p><p><a href="https://github.com/crystal-tensor/QuantumBridge/commit/${esc(repair.published_fix_commit)}"><code>${esc(repair.published_fix_commit)}</code></a></p><p>${t("该次 core-only：8276 通过、2550 跳过。保留原观测时间，不表示当前本地源码已通过。", "That core-only run: 8276 passed, 2550 skipped. Original observation time retained; not a pass for current local source.")}</p></details></section>`;
}
function pendingIntegrationView(pending) {
  if (!pending) return "";
  const { batch, scopes, sourceMatches } = pending;
  const labels = {
    resource_scope: t("资源回归", "Resource regressions"), new_runtime_scope: t("显式运行时", "Explicit runtime"),
    lifecycle_scope: t("请求生命周期", "Request lifecycle"), default_original_scope: t("原严格组：默认入口", "Original strict group: default"),
    explicit_opt_in_original_scope: t("原严格组：显式启用", "Original strict group: explicit opt-in"),
    combined_new_scope: t("联合回归", "Combined regressions"), related_graph_scope: t("既有图执行", "Existing graph execution"),
  };
  const rows = batch.profiles.flatMap(profile => scopes.map(scope => {
    const result = profile[scope];
    return `<tr><td><code>${esc(profile.profile)}</code></td><td>${labels[scope]}</td><td>${result.passed} PASS / <span class="${result.failed ? "failure" : ""}">${result.failed} FAIL</span> / ${result.skipped} SKIP</td></tr>`;
  })).join("");
  return `<div id="pending-integration"><h3>${t("待集成局部验证", "Pending integration: scoped verification")}</h3><p>${date(batch.recorded_at)} · ${sourceMatches ? t("当前源码匹配", "Current source matched") : t("历史记录：源码已变化", "Historical record: source changed")}</p><p><code>${esc(batch.source_fingerprint)}</code></p><div class="table-wrap"><table><thead><tr><th>${t("环境", "Profile")}</th><th>${t("范围", "Scope")}</th><th>${t("实际结果", "Observed result")}</th></tr></thead><tbody>${rows}</tbody></table></div><p class="failure">${t("默认入口未切换；显式运行时的局部通过不等于默认路径修复。各组存在重叠，不计为完整函数数或全套通过。", "Default admission is unchanged. Scoped opt-in success is not a default-path repair. Groups overlap and are not full functions or full-suite acceptance.")}</p><p>${t("审计报告 SHA-256", "Audit report SHA-256")} <code>${esc(batch.independent_audit_report_sha256)}</code></p></div>`;
}
function originalChildFollowupView() {
  const followup = originalChildFollowup(manifest);
  if (!followup) return "";
  return `<div id="original-child-followup"><h3>${t("原始子进程补验：与此前未接收记录分开", "Original-child follow-up: separate from earlier unadmitted records")}</h3><p>${date(followup.batch.recorded_at)} · <code>${esc(followup.batch.checkpoint)}</code></p><ul>${followup.rows.map(row=>`<li data-child-proof><code>${esc(row.profile)}</code><br>${row.passed} PASS / ${row.failed} FAIL / ${row.skipped} SKIP · NumPy ${esc(row.environment.numpy)}<br><code>${esc(row.evidence_hash)}</code></li>`).join("")}</ul><p>${t("内存票据模块保持原测试，通过主、备用基线各 20 条。Primitives 的 -s 路径只属于已批准的 Native-only 附加配置，各 5 条；不替代 NumPy 2.4.6 基线，也不是 SDK 参考验收。", "The unchanged memory-ticket module passed 20 cases in each baseline. The Primitives -s path passed 5 cases only in each approved Native-only supplement; it replaces neither the NumPy 2.4.6 baseline nor SDK reference acceptance.")}</p><p class="failure">${t("另两次 Primitives 主基线运行虽正常退出 0，但父子依赖不一致，证据仍拒收；原始未接收记录与此前选定严格失败全部保留。", "Two further Primitives baseline workers exited normally with code 0, but mismatched parent/child dependencies remain unadmitted. Earlier unadmitted records and selected strict failures remain.")}</p></div>`;
}
function testCollectionView() {
  const census = manifest.goal_execution?.test_execution_census;
  if (!census) return "";
  const rows = census.profiles.map(row => `<tr><td><code>${esc(row.profile)}</code></td><td>${fmt(row.module_count)}</td><td>${fmt(row.collected_modules)}</td><td>${fmt(row.item_count)}</td></tr>`).join("");
  const compiler = manifest.goal_execution?.compiler_execution;
  const strict = currentVerification(manifest);
  const strictCount = strict.reviewMatches ? Object.entries(strict.reviewCounts).map(([profile, count]) => `${profile}: ${fmt(count)}`).join(" / ") : t("待重新核验", "requires revalidation");
  const compilerSummary = compiler ? `<div id="compiler-execution"><h3>${t("编译目录：仍有未验收案例", "Compiler directory: acceptance incomplete")}</h3><ul>${compiler.profiles.map(row => `<li><code>${esc(row.profile)}</code>: ${fmt(row.passed_compiler_cases)} / ${fmt(row.expected_compiler_cases)} ${t("条编译测试通过；另有", "compiler tests passed; plus")} ${fmt(row.passed_reference_cases)} ${t("条 SDK 参考测试通过。", "passing SDK reference tests.")}</li>`).join("")}</ul><p class="failure">${t("两个原模块进程均在 600 秒上限后终止。未完成的 MPS 嵌套分支案例不记为通过，也不伪装成已修复；已按用例补跑并验证其他 29 条。", "Both original module processes were terminated at the 600-second cap. The incomplete nested MPS case is not a pass or a repair; the other 29 cases were separately executed and verified.")}</p><p>${t("当前选定严格失败", "Current selected strict failures")}: ${strictCount} · ${t("全套执行、完整函数合同与真机验收均未完成。", "Full-suite execution, full function contracts and hardware acceptance remain incomplete.")}</p><details><summary>${t("未验收案例与证据身份", "Outstanding case and evidence identity")}</summary>${compiler.outstanding_cases.map(id => `<p><code>${esc(id)}</code></p>`).join("")}<p>SHA-256 <code>${esc(compiler.evidence_hash)}</code></p></details></div>` : "";
  return `<section class="band" id="test-collection"><h2>${t("测试收集：不是测试通过", "Test collection is not a passing test run")}</h2><p class="muted">${t("冻结快照中已加载的测试模块和参数化用例不等于已实现函数，也不证明全量测试、SDK 共存或夸父真机通过。完整执行仍未完成。", "Loaded test modules and parameterized cases in this frozen snapshot are not implemented functions or proof of full-suite, SDK coexistence or Quafu acceptance. Full execution remains incomplete.")}</p><p>${date(census.recorded_at)} · <code>${esc(census.source_fingerprint)}</code></p><div class="table-wrap"><table><thead><tr><th>${t("环境", "Profile")}</th><th>${t("模块范围", "Module scope")}</th><th>${t("已收集模块", "Collected modules")}</th><th>${t("已发现用例", "Discovered cases")}</th></tr></thead><tbody>${rows}</tbody></table></div><p>${t("按 SDK 分进程收集；关闭第三方 pytest 插件自动加载及外网。保留原始隔离错误，明确登记只读字体查询和跨目录 helper 配置修正。", "Collected in separate SDK processes, with third-party pytest plugin autoload and external network disabled. Original isolation errors and explicit read-only font/helper-path corrections are retained.")}</p><p>SHA-256 <code>${esc(census.evidence_hash)}</code></p>${compilerSummary}</section>`;
}
function historicalDiagnosisView(row) {
  const note = row.historical_review_note;
  if (!note) return "";
  return `<h3>${t("历史诊断（未按当前源码复核）", "Historical diagnosis (not rechecked for current source)")}</h3><p><code>${esc(note.source_fingerprint)}</code> · ${esc(note.classification)}</p><p>${esc(t(note.diagnosis_zh || note.diagnosis, note.diagnosis))}</p><p>${esc(t(note.next_zh || note.next, note.next))}</p>`;
}
function processObservationView() {
  const observations=abnormalObservations(manifest.goal_execution);
  if(!observations.length) return "";
  const receiptRows = row => [
    ["JUnit SHA-256", row.junit_sha256],
    [t("导入回执 SHA-256", "Import receipt SHA-256"), row.origin_sha256],
    [t("采集输出 SHA-256", "Collection artifact SHA-256"), row.artifact_sha256],
    [t("进程回执 SHA-256", "Process receipt SHA-256"), row.process_receipt_sha256 || row.terminal_sha256],
    [t("原始源码指纹", "Original source fingerprint"), row.source_fingerprint],
    [t("环境回执 SHA-256", "Environment receipt SHA-256"), row.environment_sha256],
    [t("私有崩溃报告 SHA-256", "Private crash report SHA-256"), row.crash_report_sha256],
  ].filter(([, value])=>value).map(([label,value])=>`<dt>${label}</dt><dd><code>${esc(value)}</code></dd>`).join("");
  return `<section class="band"><h2>${t("异常进程：不计入验证", "Abnormal processes: not verification")}</h2><p class="failure">${t("退出异常原因尚未完全确认。同源复跑或隔离采集不会抹去异常，也不能证明环境共存稳定性已修复。", "Abnormal exit causes are not fully confirmed. Same-source reruns or isolated collection neither erase observations nor prove environment coexistence repaired.")}</p>${manifest.diagnostic_observations?.some(row=>row.kind==="arrow_coexistence_review") ? `<p><a href="#diag-arrow_coexistence_dependency_review">${ic("arrow-down")}${t("Arrow 版本对照：24.0.0 / 25.0.1", "Arrow version controls: 24.0.0 / 25.0.1")}</a></p>` : ""}${observations.map(row=>`<details><summary><code>${esc(row.selection)} / ${esc(row.profile)}</code> · ${esc(row.signal)} (${row.process_exit})</summary><p>${date(row.recorded_at)}</p><p>${esc(row.scope)}</p><dl>${receiptRows(row)}</dl></details>`).join("")}</section>`;
}
function historicalEvidenceView() {
  return `<section class="band"><h2>${t("历史严格测试：不是当前源码认证", "Historical strict tests: not current-source certification")}</h2><p class="muted">${t("下列记录属于更早的冻结批次，不随本次快照刷新而升级为当前源码通过。", "These earlier frozen batches do not become current-source passes when the snapshot is refreshed.")}</p><div class="table-wrap"><table><thead><tr><th>${t("批次", "Batch")}</th><th>PASS</th><th>FAIL</th><th>SKIP</th><th>${t("证据时间 / SHA-256", "Evidence time / SHA-256")}</th></tr></thead><tbody>${manifest.tests.map(run => `<tr><td><button class="name-link" data-run="${run.name}">${esc(run.name)}</button></td><td>${run.passed}</td><td class="${run.failed ? "failure" : ""}">${run.failed}</td><td>${run.skipped}</td><td><small>${date(run.recorded_at)}<br><code>${run.evidence_hash.slice(0, 20)}…</code></small></td></tr>`).join("")}</tbody></table></div></section>
  <section class="band"><h2>${t("夸父实跑收据：执行与业务验收分开", "Quafu receipts: execution is not domain acceptance")}</h2><p class="muted">${t("已有任务记录不能替代独立硬件认证，也不能标记电路使用的每个函数已通过真机验收。业务容差未批准的记录保留 INCONCLUSIVE。", "Task records are not independent certification, nor acceptance of every function in a circuit. Unapproved domain tolerances remain INCONCLUSIVE.")}</p><div class="receipt-list">${manifest.hardware.map(hardwareReceiptView).join("")}</div></section>`;
}
function hardwareReceiptView(r) {
  return `<article><div><h3>${esc(r.case)} / ${esc(r.method)}</h3><code>${esc(r.task_id)}</code><p>${esc(r.backend)} · ${r.qubits ?? "?"} qubits · ${r.shots} shots · ${t("计数合计", "Count sum")} ${r.count_sum}</p>${r.observed_at ? `<small>${date(r.observed_at)}</small>` : ""}${r.public_receipt ? `<a href="${esc(r.public_receipt)}">${t("原始收据与本批失败记录", "Receipts and batch failures")}</a>` : ""}</div><div><span class="receipt-state">${esc(r.acceptance)}</span><small>${t("实跑观测 / 业务未验收", "Observed run / domain not accepted")}</small><code title="${esc(r.artifact_hash)}">SHA ${esc((r.artifact_hash || "").slice(0, 16))}…</code></div></article>`;
}
function planView() {
  const gates = manifest.acceptance_scope?.final_gates || [];
  return `<section class="band"><h2>${t("完整目标验收门禁", "Full-goal acceptance gates")}</h2><p class="muted">${t("新目标已启动。首次完整分母与关键路径审查截止：2026-11-18；当前仍属高风险、未验证预测，不承诺未经验收的全兼容。", "Goal active. First census and critical-path review due 2026-11-18; forecast remains high-risk and unverified, not a promise of unaudited parity.")}</p><dl>${gates.map(g => `<dt>${esc(g.id)}</dt><dd>${esc(g.requirement)}<br><strong>${esc(g.state)}</strong></dd>`).join("")}</dl></section>${milestoneView()}`;
}
function runtimeAuditView() {
  const fullRuntime = manifest.datasets.find(row => row.id === "runtime");
  const audits=(manifest.runtime_census || []).map(audit=>{
    const receipts=audit.collection_receipts?.length ? `<p>${t("按 SDK 隔离采集，原版本未改；不证明两套 SDK 共存稳定，也不是函数实现验收。", "Collected in separate SDK processes with unchanged versions; not SDK coexistence or function acceptance.")}</p><ul>${audit.collection_receipts.map(receipt=>`<li><code>${esc(receipt.isolation)}</code> · exit ${receipt.exit}<br><code>${esc(receipt.receipt_sha256)}</code></li>`).join("")}</ul>` : "";
    const traversal=(audit.traversal_audits || []).map(scope=>`<li><code>${esc(scope.family)}</code> · ${esc(scope.state)}<br>${fmt(scope.attempted_modules.length)} ${t("模块已尝试", "modules attempted")} · ${fmt(scope.pending_modules.length)} ${t("模块待处理", "modules pending")} · ${fmt(scope.deferred_modules.length)} ${t("私有或测试路径待审", "private/test paths pending review")} · ${fmt((scope.namespace_mutations_after_collection || []).length)} ${t("模块需复查导入顺序变化", "modules need import-order rescan")}</li>`).join("");
    const groups = audit.object_identity_groups_artifact;
    const modules=(groups ? `<li><a href="./src/progress/data/${esc(groups.file)}" download>${t("完整进程内对象分组", "Complete worker-local object groups")} · ${fmt(audit.object_identity_group_count)}</a><br>${t("对象组不是独立函数分母或实现验收。", "Object groups are not unique-function denominators or implementation acceptance.")}</li>` : "")+audit.modules.map(module=>`<li><code>${esc(module.name)}</code> · ${esc(module.version || t("未安装，仍在范围内", "Not installed; remains in scope"))}${module.available===false ? `<br><span class="failure">${t("导入未完成，仍在范围内", "Import incomplete; remains in scope")}: ${esc(module.error || "unverified")}</span>` : ""}</li>`).join("");
    return `<details><summary>${esc(audit.profile)} · ${fmt(audit.records)} ${t("候选", "candidates")} · ${fmt(audit.inherited_contexts)} ${t("继承上下文", "inherited contexts")}</summary><p>${date(audit.collected_at)} · ${audit.signature_reviews_pending} ${t("项签名待核实", "signatures pending review")}</p>${receipts}${traversal ? `<ul class="traversal-summary">${traversal}</ul>` : ""}<ul>${modules}</ul><p>${audit.unresolved.length} ${t("项身份问题待审；清单未封闭。", "identity issues pending review; census open.")}</p></details>`;
  }).join("");
  return `<section class="band"><h2>${t("公共导出与继承清点", "Public-export and inheritance census")}</h2><p class="muted">${t("当前覆盖列出的模块；可选包、导入顺序、借用符号、闭包身份和缺失签名仍待审核，尚不能作为全量分母。", "Listed modules are covered; optional packages, import order, foreign exports, closure identities and missing signatures remain open. Not a full denominator.")}</p><div class="case-links">${fullSnapshotLink()}<a href="./src/progress/data/${esc(fullRuntime.file)}" download>${t("完整导出与继承清单", "Complete export and inheritance inventory")} (JSON.gz)</a></div>${audits}</section>`;
}
function runtimeDetail(row) {
  if (!row.runtime_observations) return "";
  return `<h3>${t("公共暴露路径与继承合同", "Public exposure and inherited contracts")}</h3><ul>${row.exposures.map(name => `<li><code>${esc(name)}</code></li>`).join("")}</ul>${row.runtime_observations.map(observation => `<details><summary>${esc(observation.profile)} · ${t(observation.inherited ? "继承方法" : "本地声明", observation.inherited ? "Inherited" : "Local declaration")}${observation.canonical_identity_review_required ? ` · ${t("身份待审核", "Identity review required")}` : ""}</summary>${observation.collection_isolation ? `<p>${t("采集隔离进程", "Collection isolation")}: <code>${esc(observation.collection_isolation)}</code></p>` : ""}<p><code>${esc(observation.declared_in || observation.canonical_id)}</code></p><pre>${esc(JSON.stringify(observation.signature, null, 2))}</pre><code>${esc(observation.source_hash || "unverified")}</code></details>`).join("")}`;
}
function namespaceAuditView() {
  return `<section class="band namespace-census"><h2>${t("递归命名空间候选", "Recursive namespace candidates")}</h2><p class="muted">${t("只读取安装包文件清单和哈希，未导入 SDK 模块。公开路径不等于公开 API；私有、测试路径及未安装包不自动排除。数量不能当作函数分母或完成率。", "Installed file metadata and hashes only; no SDK module imports. Public paths are not public API; private/test paths and absent packages are not automatically excluded. Counts are not a function denominator or completion rate.")}</p>${(manifest.namespace_census || []).map(audit => `<details><summary>${esc(audit.profile)} · ${fmt(audit.candidate_modules)} ${t("模块候选", "module candidates")}</summary><p>${date(audit.collected_at)} · ${fmt(audit.public_path_candidates)} ${t("公开路径候选，仅", "public-path candidates; only")} ${fmt(audit.public_path_runtime_inspected)} ${t("个已检视运行时导出", "with runtime exports inspected")}</p><div class="table-wrap"><table><thead><tr><th>${t("包", "Package")}</th><th>${t("版本", "Version")}</th><th>${t("模块候选", "Module candidates")}</th></tr></thead><tbody>${audit.packages.map(row => `<tr><td><code>${esc(row.name)}</code></td><td>${esc(row.version || t("未安装，仍在范围内", "Not installed; still in scope"))}</td><td>${row.available ? fmt(row.candidate_modules) : t("待清点", "Pending census")}</td></tr>`).join("")}</tbody></table></div><a href="./src/progress/data/${esc(audit.file)}" download>${ic("download")}${t("完整命名空间清单", "Full namespace inventory")} (.json.gz)</a><p>SHA-256 <code>${esc(audit.artifact_hash)}</code></p></details>`).join("")}</section>`;
}
function contractMigrationView() {
  const migrations = approvedMigrations(manifest);
  if (!migrations.rows.length) return "";
  return `<section class="band"><h2>${t("经 owner 明确批准的合同迁移", "Owner-approved contract migrations")}</h2><p class="muted">${t("这些文件不计入“旧测试未改”数量。只迁移批准的案例；原数学输入、容差和数学断言保留，生产身份与资源保护不变。", "These files are excluded from unchanged-test counts. Only approved cases migrate; original mathematical inputs, tolerances and mathematical assertions remain, with production identity and resource protection unchanged.")}</p>${migrations.historicalOnly ? `<p>${t("历史授权记录：不是当前测试通过证据。", "Historical approval records: not current passing-test evidence.")} <code>${esc(migrations.sourceFingerprint)}</code></p>` : ""}${migrations.rows.map(migration => `<details><summary><code>${esc(migration.file)}</code> · ${migration.case_ids.length} ${t("项", "cases")}</summary><p>${esc(migration.approval_summary)}</p><dl><dt>${t("迁移前 SHA", "Before SHA")}</dt><dd><code>${esc(migration.before_sha256)}</code></dd><dt>${t("迁移后 SHA", "After SHA")}</dt><dd><code>${esc(migration.after_sha256)}</code></dd></dl><ul>${migration.case_ids.map(id => `<li><code>${esc(id)}</code></li>`).join("")}</ul></details>`).join("")}</section>`;
}
function diagnosticView() {
  const observations = manifest.diagnostic_observations || [];
  if (!observations.length) return "";
  return `<section class="band"><h2>${t("诊断对照：不计入验收通过", "Diagnostic controls: not acceptance passes")}</h2><p class="muted">${t("框架层最小复现与 Native 资源生命周期分开记录。诊断不豁免原严格失败，也不升级任何函数状态。", "Framework reproductions and Native resource lifetimes are recorded separately. Diagnostics neither waive strict failures nor upgrade any function.")}</p><div class="case-links"><a href="./downloads/tensorflow_cached_cos_probe.py" download>${ic("download")}${t("最小 TensorFlow 对照代码", "Minimal TensorFlow control code")}</a>${observations.some(row=>row.kind==="arrow_coexistence_review") ? `<a href="./downloads/arrow_qiskit_import_probe.py" download>${ic("download")}${t("Arrow/Qiskit 导入对照代码", "Arrow/Qiskit import control code")}</a>` : ""}</div>${observations.map(row => `<details id="diag-${esc(row.id)}"><summary><code>${esc(row.id)}</code> · ${row.source_match ? t("当前诊断身份匹配", "Current diagnostic identity matched") : t("历史诊断，身份已变化", "Historical diagnostic; identity changed")}</summary><p>${date(row.recorded_at)}</p><p>SHA-256 <code>${esc(row.evidence_hash)}</code></p><pre>${esc(JSON.stringify(row.report,null,2))}</pre></details>`).join("")}</section>`;
}
function milestoneView() {
  const milestones = [["2026-12-11", "封闭验收分母与稳定基线", "Close the census & stabilize baseline", "函数、继承方法、版本矩阵；修复全部严格失败；共享协议。", "Functions, inherited methods, version matrix; strict failures; shared protocols."], ["2027-01-11", "Qiskit 核心能力", "Qiskit core", "线路、算子、编译、序列化与 Primitives V2 完整合同。", "Circuit, operators, compilation, serialization and Primitives V2 contracts."], ["2027-02-11", "PennyLane 核心融合", "PennyLane core fusion", "QNode、Device、变换、噪声、多框架一二阶微分。", "QNode, Device, transforms, noise, multi-framework first/second derivatives."], ["2027-03-11", "生态与十九方向", "Ecosystem & 19 directions", "算法、化学、金融、优化、机器学习及承诺生态。", "Algorithms, chemistry, finance, optimization, ML and committed ecosystem."], ["2027-04-11", "夸父与组合验证", "Quafu & composition", "真机协议、任务收据、组合工作流、差分和压力测试。", "Hardware protocol, receipts, composed workflows, differential and stress tests."], ["2027-05-11", "交付与完整验收", "Delivery & full acceptance", "完整双版本与 SDK-free 门禁、文档、Notebook、线上一致性；Studio 最后。", "Dual-version and SDK-free gates, docs, notebooks, published identity. Studio last."]];
  return `<div class="notice">${ic("calendar-clock")}<p>${t("2026-11-11 → 2027-05-11。这是拟定里程碑，不代表工作已启动或六个月完成已得到保证。首周必须核算关键路径和资源；预测超期立即披露，不自行延期或缩小目标。", "2026-11-11 → 2027-05-11. Proposed milestones, not proof of execution or a six-month guarantee. Audit the critical path and resources in week one; surface delays without silently extending or shrinking scope.")}</p></div><ol class="timeline">${milestones.map(([due, zh, en, detail, detailEn], i) => `<li><div class="milestone">${i + 1}</div><div><time>${due}</time><h2>${t(zh, en)}</h2><p>${t(detail, detailEn)}</p></div><span class="planned">${t("待验收", "Pending acceptance")}</span></li>`).join("")}</ol><section class="band"><h2>${t("每个函数的验收门槛", "Per-function acceptance gates")}</h2><div class="policy-list">${statuses.map(s => `<div>${badge(s)}<p>${esc(manifest.status_policy[s])}</p></div>`).join("")}</div><h2>${t("清单尚未封闭的原因", "Open census boundaries")}</h2><ul>${manifest.census_limits.map(x => `<li>${esc(x)}</li>`).join("")}</ul><p><a href="./downloads/quantumbridge-six-month-goal.txt" download>${t("下载完整 /goal 提示词", "Download the full /goal prompt")}</a></p></section><section class="band"><h2>${t("参考版本与可选包", "Reference profiles & optional packages")}</h2>${manifest.profiles.map(p => `<details><summary>${esc(p.name)} · ${p.packages.filter(x => x.available).length}/${p.packages.length} ${t("可用包", "available packages")}</summary><ul>${p.packages.map(x => `<li><code>${esc(x.name)}</code> ${esc(x.version || t("未安装，仍保留在验收范围", "Not installed; remains in scope"))}</li>`).join("")}</ul></details>`).join("")}</section>`;
}
async function renderView() {
  const generation = ++viewGeneration, tab = state.tab;
  root.querySelectorAll(".tabs button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.tab === state.tab)));
  if (tab === "functions" && !datasets[state.dataset]) {
    root.setAttribute("aria-busy", "true");
    root.querySelector("#view").innerHTML = `<p role="status">${t("正在读取函数清单…", "Loading function register…")}</p>`;
    try { await loadDataset(state.dataset); }
    catch (error) {
      if (generation !== viewGeneration) return;
      root.setAttribute("aria-busy", "false");
      root.querySelector("#view").innerHTML = `<p role="alert">${esc(error.message)}</p><button class="icon-button" data-retry title="${t("重试加载", "Retry loading")}" aria-label="${t("重试加载", "Retry loading")}">${ic("rotate-cw")}</button>`;
      icons(); return;
    }
    if (generation !== viewGeneration) return;
  }
  if (["evidence", "plan"].includes(tab) && manifest.deferred_evidence) {
    root.setAttribute("aria-busy", "true");
    root.querySelector("#view").innerHTML = `<p role="status">${t("正在读取完整证据…", "Loading complete evidence…")}</p>`;
    try { await loadEvidence(); }
    catch (error) {
      if (generation !== viewGeneration) return;
      root.setAttribute("aria-busy", "false");
      root.querySelector("#view").innerHTML = `<p role="alert">${t("完整证据加载失败。", "Unable to load complete evidence.")} ${esc(error.message)}</p><button class="icon-button" data-retry title="${t("重试加载", "Retry loading")}" aria-label="${t("重试加载", "Retry loading")}">${ic("rotate-cw")}</button>`;
      icons(); return;
    }
    if (generation !== viewGeneration) return;
  }
  root.setAttribute("aria-busy", "false");
  root.querySelector("#view").innerHTML = ({ overview, functions: functionView, domains: domainView, evidence: evidenceView, plan: planView }[state.tab])()+ (state.tab === "plan" ? runtimeAuditView()+namespaceAuditView() : state.tab === "evidence" ? diagnosticView()+contractMigrationView() : state.tab === "overview" ? historicalArchiveView() : "");
  if(state.tab==="evidence")root.querySelector("#current-validation > p.failure")?.insertAdjacentHTML("afterend",referenceValidationView());
  const compiler = root.querySelector("#compiler-execution");
  const compilerRuns = (manifest.verification || []).filter(row => row.name.startsWith("compiler-matrix-"));
  if (compiler && compilerRuns.some(row => !row.source_match)) {
    compiler.querySelector("h3").insertAdjacentHTML("afterend", `<p class="muted">${t("以下编译结果保留旧快照的指纹和测试时间，不代表当前源码的完整编译回归。", "Compiler results retain their earlier source fingerprints and test times, not current-source full regression.")}</p>`);
  }
  if (compiler && compilerRuns.length && compilerRuns.every(row => row.source_fingerprint !== manifest.source.fingerprint)) {
    compiler.querySelector("h3").insertAdjacentHTML("afterend", `<p class="muted">${t("核心源码已变化。此处编译结果保留旧快照的指纹和测试时间，不是当前源码的完整编译验收。", "Core source has changed. These compiler results retain the earlier fingerprint and test times, not current-source compiler acceptance.")}</p>`);
  }
  if (state.tab === "overview" && historyTransport) {
    const spans = historyTransport.format === historyIndexSpanFormat;
    root.querySelector("#historical-archive .case-links")?.insertAdjacentHTML("beforeend",
      `<a data-history-index-download href="./src/progress/data/${esc(spans ? 'history.json' : historyTransport.file)}" download>${ic("download")}${spans ? t("历史索引分片清单", "History index spans") : t("历史索引原始数据", "Original history index")}</a>`);
  }
  if (state.tab === "overview" && manifest.identity_group_storage) {
    root.querySelector("#historical-archive .case-links")?.insertAdjacentHTML("beforeend",
      `<a href="./downloads/restore-identity-groups.py" download>${ic("download")}${t("身份分组恢复工具", "Identity-group restoration tool")}</a>`);
  }
  icons();
}
async function detail(id) {
  let row = datasets[state.dataset].find(r => r.id === id);
  if (!row) return;
  const dialog = root.querySelector("#detail");
  dialog.dataset.detailId = id;
  if (row.detail_bucket) {
    dialog.innerHTML = `<header><h2 id="detail-title">${esc(row.name)}</h2><button class="icon-button" data-close aria-label="${t("关闭", "Close")}">${ic("x")}</button></header><div class="detail-body" role="status">${t("正在加载…", "Loading…")}</div>`;
    icons(); dialog.showModal();
    try {
      const key = row.detail_bucket;
      if (!runtimeDetails.has(key)) runtimeDetails.set(key, await verifiedDataset(manifest.datasets.find(x => x.id === "runtime").browser.details[key]));
      const full = runtimeDetails.get(key).find(item => item.id === id);
      if (!full) throw new Error("Missing runtime observation");
      row = { ...row, ...full };
    } catch (error) { dialog.querySelector(".detail-body").textContent = error.message; return; }
    if (!dialog.open || dialog.dataset.detailId !== id) return;
  }
  dialog.innerHTML = `<header><h2 id="detail-title">${esc(row.name)}</h2><button class="icon-button" data-close title="${t("关闭", "Close")}" aria-label="${t("关闭", "Close")}">${ic("x")}</button></header><div class="detail-body">${badge(row.status)}<p>${esc(reason(row))}</p><h3>${t("签名 / 来源", "Signature / origin")}</h3><pre>${esc(row.signatures?.join("\n") || row.signature || t("签名待审核", "Signature review pending"))}</pre><dl><dt>${t("模块", "Module")}</dt><dd><code>${esc(row.module)}</code></dd><dt>${t("声明位置", "Declaration")}</dt><dd><code>${esc(row.file || "historical export")}${row.line ? `:${row.line}` : ""}</code></dd><dt>SHA-256</dt><dd><code>${esc(row.source_hash || t("未记录", "Not recorded"))}</code></dd><dt>${t("Native 对应", "Native mapping")}</dt><dd>${row.origin === "native" ? esc(row.name) : t("待逐合同确认，不能按同名推定", "Contract review pending; not inferred by name")}</dd><dt>${t("当前严格测试", "Current strict tests")}</dt><dd>${t("尚无本函数当前源码的完整审计证据", "No audited full-contract evidence for this function's current source")}</dd><dt>${t("夸父真机", "Quafu hardware")}</dt><dd>${t("未逐函数验证；经典函数的适用性另审", "Not function-verified; classical applicability reviewed separately")}</dd></dl><h3>${t("下一步验收", "Next acceptance")}</h3><p>${t("确认目标版本与公共暴露路径；映射 Native 入口；核验参数、形状、数值、错误、资源、序列化和梯度合同；在相同源码指纹下登记独立测试。", "Review target version and public exposure; map Native entry; validate arguments, shapes, numerics, errors, resources, serialization and derivative contracts; attach independent tests for the same source hash.")}</p></div>`;
  if (row.review) {
    const accepted = fullContractReview(row, register().source.fingerprint);
    if (accepted) {
      for (const term of dialog.querySelectorAll("dt")) {
        if (term.textContent === t("Native 对应", "Native mapping")) term.nextElementSibling.textContent = row.review.native_entry;
        if (term.textContent === t("当前严格测试", "Current strict tests")) term.nextElementSibling.textContent = t("本函数合同通过；不代表全项目严格套件通过。", "This function's contract passed; the full project strict suite has not.");
      }
      const heading = [...dialog.querySelectorAll(".detail-body > h3")].find(item => item.textContent === t("下一步验收", "Next acceptance"));
      heading.textContent = t("验收边界", "Acceptance boundary");
      heading.nextElementSibling.textContent = t("验收限于下列固定版本、源码指纹及逐项合同。未扩展为完整 SDK、所有平台或夸父真机认证。", "Acceptance is bound to the pinned versions, source fingerprint and per-function contracts below, not the whole SDK, all platforms or Quafu hardware.");
    }
    const missingScope = t("尚未单独登记逐函数验证范围；批次证据不等于本函数完整验收。", "Per-function evidence scope is not yet registered; batch evidence does not certify this full function.");
    const scope=t(row.review.evidence_scope_zh || row.review.evidence_scope || missingScope, row.review.evidence_scope || missingScope);
    const remaining=t(row.review.remaining_zh || row.review.remaining || "", row.review.remaining || "");
    const evidenceFile = accepted ? functionEvidenceFilename(row.review) : null;
    if (evidenceFile) {
      const bundle = new URL(`./data/${evidenceFile}`, import.meta.url);
      dialog.querySelector(".detail-body").insertAdjacentHTML("beforeend", `<p><a data-function-contracts href="${esc(bundle.href)}" download>${t("下载本批逐函数验收原始证据（gzip JSON）", "Download this batch's per-function evidence (gzip JSON)")}</a></p>`);
    }
    dialog.querySelector(".detail-body").insertAdjacentHTML("beforeend", `<h3>${accepted ? t("已验收的函数合同", "Accepted function contract") : t("已登记的局部合同", "Recorded scoped contract")}</h3><p>${accepted ? t("已按当前固定合同验收；原有严格失败、未封闭分母与未发布核心源码仍单独披露。", "Accepted against the current pinned contract; existing strict failures, the open denominator and unpublished core remain separately disclosed.") : t("以下为当前源码的局部审查，不代表完整函数、SDK 或真机验收通过。", "This is a scoped review for the current source, not full function, SDK or hardware acceptance.")}</p><dl><dt>${t("Native 对应入口", "Native entry")}</dt><dd><code>${esc(row.review.native_entry || row.name)}</code></dd><dt>${t("验证范围", "Evidence scope")}</dt><dd>${esc(scope)}</dd><dt>${t("仍待验收", "Remaining acceptance")}</dt><dd>${esc(remaining)}</dd></dl><details><summary>${t("合同与证据身份", "Contract and evidence identity")}</summary><pre>${esc(JSON.stringify(row.review, null, 2))}</pre></details>`);
  }
  dialog.querySelector(".detail-body").insertAdjacentHTML("beforeend", runtimeDetail(row));
  icons(); if (!dialog.open) dialog.showModal();
}
root.addEventListener("click", async event => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.hasAttribute("data-lang")) { state.en = !state.en; const u = new URL(location); u.searchParams.set("lang", state.en ? "en" : "zh"); historyReplace(u); shell(); }
  else if (button.dataset.tab) { state.tab = button.dataset.tab; renderView(); }
  else if (button.hasAttribute("data-retry")) renderView();
  else if (button.dataset.family) { state.family = button.dataset.family; state.module = ""; state.tab = "functions"; state.page = 0; state.dataset = "target"; renderView(); }
  else if (button.dataset.dataset) { button.disabled = true; root.setAttribute("aria-busy", "true"); try { await loadDataset(button.dataset.dataset); state.dataset = button.dataset.dataset; state.family = ""; state.module = ""; state.page = 0; renderView(); } catch (e) { alert(e.message); } finally { button.disabled = false; root.setAttribute("aria-busy", "false"); } }
  else if (button.dataset.detail) detail(button.dataset.detail);
  else if (button.dataset.page) { state.page += Number(button.dataset.page); renderView(); }
  else if (button.dataset.evidencePage) { state.evidencePage += Number(button.dataset.evidencePage); renderView(); }
  else if (button.dataset.backlogPage) { state.backlogPage += Number(button.dataset.backlogPage); renderView(); }
  else if (button.hasAttribute("data-reset")) { Object.assign(state, { query: "", family: "", module: "", status: "", kind: "", hardware: "", page: 0 }); renderView(); }
  else if (button.hasAttribute("data-close")) root.querySelector("#detail").close();
  else if (button.dataset.run) { const run = manifest.tests.find(x => x.name === button.dataset.run); const dialog = root.querySelector("#detail"); dialog.innerHTML = `<header><h2 id="detail-title">${esc(run.name)}</h2><button class="icon-button" data-close aria-label="${t("关闭", "Close")}">${ic("x")}</button></header><div class="detail-body"><p>${t("历史证据，当前源码未匹配。", "Historical evidence; current source unmatched.")}</p><code>${run.evidence_hash}</code><h3>${t("失败测试 ID", "Failure IDs")}</h3><ul>${run.failure_ids.map(id => `<li><code>${esc(id)}</code></li>`).join("") || `<li>${t("本批历史记录无失败", "No failures in this historical batch")}</li>`}</ul></div>`; icons(); dialog.showModal(); }
  else if (button.hasAttribute("data-csv")) { const rows = filterRows(datasets[state.dataset], state); const fields = ["name", "kind", "status", "module", "file", "line", "hardware", "source_hash"]; const cell = x => `"${String(x ?? "").replace(/"/g, '""')}"`; const csv = [fields, ...rows.map(row => fields.map(k => row[k]))].map(row => row.map(cell).join(",")).join("\r\n"); const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" })); const a = document.createElement("a"); a.href = url; a.download = `quantumbridge-${state.dataset}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
});
function historyReplace(url) { window.history.replaceState(null, "", url); }
root.addEventListener("change", event => { const field = event.target.dataset.filter; if (field) { state[field] = event.target.value; if (field === "family") state.module = ""; state.page = 0; renderView(); } if (event.target.id === "domain") { state.domain = event.target.value; renderView(); } });
root.addEventListener("input", event => { if (event.target.id !== "query") return; const selection = event.target.selectionStart; state.query = event.target.value; state.page = 0; renderView(); const input = root.querySelector("#query"); input.focus(); input.setSelectionRange(selection, selection); });
try {
  manifest = await json(new URL("./data/manifest-browser.json.gz", import.meta.url));
  shell();
  const refreshOverview = () => { if (state.tab === "overview") renderView(); };
  const targetReady = loadDataset("target").then(() => { targetLoadError = undefined; refreshOverview(); })
    .catch(error => { targetLoadError = error.message; refreshOverview(); });
  const historyReady = (async () => {
    const historyURL = new URL("./data/history.json", import.meta.url);
    const historyWire = await json(historyURL);
    historyTransport = historyIndexReference(historyWire);
    history = await restoreHistoryIndex(historyWire, historyURL);
    try { archiveInfo = archiveDescriptor(await json(new URL("./data/history-archive.json", import.meta.url))); }
    catch { archiveInfo = null; }
    refreshOverview();
  })().catch(error => { historyLoadError = error.message; refreshOverview(); });
  void Promise.allSettled([targetReady, historyReady]);
  setInterval(() => {
    if (isStale(register().generated_at) && !root.querySelector(".snapshot .stale")) shell();
    else if (observedAcceptance && isStale(observedAcceptance.recordedAt)
        && root.querySelector('[data-overview-acceptance][data-stale="false"]')) refreshOverview();
  }, 60000);
} catch (error) {
  root.setAttribute("aria-busy", "false"); root.innerHTML = `<main><h1>${t("工程快照暂不可用", "Engineering snapshot unavailable")}</h1><div class="snapshot">${publicationClock()}</div><p>${esc(error.message)}</p><a href="./framework.html">${t("返回首页", "Return home")}</a></main>`;
  icons();
}
