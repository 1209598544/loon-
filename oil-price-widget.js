// 油价桌面小组件 - Scriptable 用
// 数据源: https://m.wannianli.tianqi.com/jisuanqi/youjia
// 用法:
//  1. iPhone 装 Scriptable App (App Store 免费)
//  2. 在 Scriptable 里点 + 新建脚本, 把这个文件全部内容粘贴进去, 保存, 名字随便, 比如 “油价”
//  3. 长按桌面 -> 添加小组件 -> 选 Scriptable -> 选小号或中号 -> 点小组件选刚才保存的脚本
//  4. 长按小组件 -> 编辑小组件 -> 参数里填省份, 比如 “广东”, 不填默认广东
// 小组件会由系统定时刷新, 点一下小组件也会刷新
// 只显示 92 和 95, 不显示 98 和柴油
//
// ===== 在这里改默认设置 =====
const DEFAULT_PROVINCE = "广东";
// ============================

const URL = "https://m.wannianli.tianqi.com/jisuanqi/youjia";

// 参数: 小组件设置里的参数, 就是省份, 比如 “广东”
let province = DEFAULT_PROVINCE;
try {
  const p = (typeof args !== "undefined" && args.widgetParameter) ? String(args.widgetParameter).trim() : "";
  if (p) province = p.split(/[,，、\s]+/)[0];
} catch (e) {}

function parsePrices(text, prov) {
  const plain = text.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ");
  const norm = plain.replace(/\s+/g, " ");
  const esc = prov.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(esc + "\\s+(\\d+\\.\\d{2})\\s+(\\d+\\.\\d{2})\\s+(\\d+\\.\\d{2})\\s+(\\d+\\.\\d{2})");
  const m = norm.match(re);
  if (!m) return null;
  return [m[1], m[2], m[3], m[4]];
}

function parseUpdateTime(text) {
  const m = text.match(/汽油柴油价格表最新时间[：:]\s*([0-9-]+\s*[0-9:]+)/);
  if (m) {
    // 2026-12-02 01:00 -> 12-02 01:00
    return m[1].replace(/^\d{4}-/, "");
  }
  return "";
}

async function fetchPrices() {
  const req = new Request(URL);
  req.headers = { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" };
  req.timeoutInterval = 15;
  const html = await req.loadString();
  const prices = parsePrices(html, province);
  if (!prices) throw new Error("parse failed");
  return { prices, updateTime: parseUpdateTime(html) };
}

async function loadData() {
  const fm = FileManager.local();
  const cachePath = fm.joinPath(fm.cacheDirectory(), "oil-price-" + province + ".json");
  try {
    const data = await fetchPrices();
    try { fm.writeString(cachePath, JSON.stringify({ ...data, savedAt: new Date().toISOString() })); } catch (e) {}
    return { ...data, fromCache: false };
  } catch (e) {
    try {
      if (fm.fileExists(cachePath)) {
        const cached = JSON.parse(fm.readString(cachePath));
        return { prices: cached.prices, updateTime: cached.updateTime || "", fromCache: true };
      }
    } catch (e2) {}
    throw e;
  }
}

function buildWidget(data) {
  const widget = new ListWidget();
  widget.setPadding(14, 16, 14, 16);
  const gradient = new LinearGradient();
  gradient.locations = [0, 1];
  gradient.colors = [new Color("#1c1c1e"), new Color("#2c2c2e")];
  widget.backgroundGradient = gradient;

  // 只显示 92 和 95, prices[0] 是 92, prices[1] 是 95
  const items = [
    { label: "92号", price: data.prices[0] },
    { label: "95号", price: data.prices[1] },
  ];

  // 顶部: 省份
  const title = widget.addText(province + "油价");
  title.font = Font.boldSystemFont(14);
  title.textColor = new Color("#a1a1a6");
  widget.addSpacer(10);

  const isMedium = (typeof config !== "undefined" && config.widgetFamily === "medium") || (typeof config !== "undefined" && config.widgetFamily === "large");
  if (isMedium) {
    // 中号: 92 和 95 并排, 留白大一点
    const row = widget.addStack();
    row.layoutHorizontally();
    for (const item of items) {
      const col = row.addStack();
      col.layoutVertically();
      const lab = col.addText(item.label);
      lab.font = Font.systemFont(13);
      lab.textColor = new Color("#a1a1a6");
      col.addSpacer(4);
      const val = col.addText("¥" + item.price);
      val.font = Font.boldSystemFont(28);
      val.textColor = Color.white();
      row.addSpacer();
    }
  } else {
    // 小号: 92 一行, 95 一行, 干净
    for (const item of items) {
      const row = widget.addStack();
      row.layoutHorizontally();
      row.centerAlignContent();
      const lab = row.addText(item.label);
      lab.font = Font.systemFont(14);
      lab.textColor = new Color("#a1a1a6");
      row.addSpacer();
      const val = row.addText("¥" + item.price);
      val.font = Font.boldSystemFont(26);
      val.textColor = Color.white();
      widget.addSpacer(8);
    }
  }

  widget.addSpacer();
  // 底部: 更新时间, 小字
  const timeText = widget.addText(data.updateTime ? "更新于 " + data.updateTime : "");
  timeText.font = Font.systemFont(11);
  timeText.textColor = new Color("#8e8e93");

  if (data.fromCache) {
    const c = widget.addText("离线缓存");
    c.font = Font.systemFont(10);
    c.textColor = new Color("#ff9f0a");
  }

  widget.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
  return widget;
}

async function main() {
  let widget;
  try {
    const data = await loadData();
    widget = buildWidget(data);
  } catch (e) {
    widget = new ListWidget();
    widget.setPadding(12, 14, 12, 14);
    widget.backgroundColor = new Color("#1c1c1e");
    const t1 = widget.addText(province + "油价");
    t1.font = Font.boldSystemFont(14);
    t1.textColor = Color.white();
    widget.addSpacer(8);
    const t2 = widget.addText("获取失败, 点一下重试");
    t2.font = Font.systemFont(13);
    t2.textColor = new Color("#ff453a");
  }
  if (typeof config !== "undefined" && config.runsInApp) {
    await widget.presentSmall();
  } else {
    Script.setWidget(widget);
  }
  Script.complete();
}

await main();
