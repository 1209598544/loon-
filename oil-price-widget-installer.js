// 油价小组件安装器 - Scriptable 用
// Scriptable 本身没有从网址导入的功能, 所以先粘贴这个短脚本, 运行一次,
// 它会自动从 GitHub 下载完整的小组件并保存为“油价”, 你就不用手动粘长代码了。
// 用法:
//  1. 在 Scriptable 里点 + 新建脚本, 把这个文件的内容粘贴进去, 保存
//  2. 点运行, 等提示安装成功
//  3. 长按桌面 -> 添加小组件 -> 选 Scriptable -> 选小号或中号 -> 选“油价”
//  4. 长按小组件 -> 编辑小组件 -> 参数里填省份, 比如“广东”, 不填默认广东

const WIDGET_URL = "https://raw.githubusercontent.com/1209598544/loon-/main/oil-price-widget.js";
const SCRIPT_NAME = "油价";

const code = await new Request(WIDGET_URL).loadString();
if (!code || !code.includes("ListWidget")) {
  throw new Error("下载失败, 请检查网络后重试");
}

// 按当前脚本存在 iCloud 还是本机, 选对应的文件夹, 这样保存后 Scriptable 里就能看到
const useICloud = (typeof module !== "undefined" && module.filename || "").includes("iCloud");
const fm = useICloud ? FileManager.iCloud() : FileManager.local();
fm.writeString(fm.joinPath(fm.documentsDirectory(), SCRIPT_NAME + ".js"), code);

const alert = new Alert();
alert.title = "安装成功";
alert.message = "油价小组件已下载好, 点确定后会打开它, 再长按桌面添加 Scriptable 小组件选它就行。";
alert.addAction("确定");
await alert.present();
Safari.open("scriptable:///open?scriptName=" + encodeURIComponent(SCRIPT_NAME));
Script.complete();
