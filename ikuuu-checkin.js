// ikuuu 每日自动签到脚本（Loon 用）
// 两种运行模式共用一个文件：
//  1. http-request 模式：打开 ikuuu.org 的用户中心时，自动抓取登录 Cookie 保存到本地
//  2. cron 模式：每天定时用保存的 Cookie 请求签到接口，并通知结果
// 签到接口：POST https://ikuuu.org/user/checkin（SSPanel 通用接口）

var COOKIE_KEY = "ikuuu_cookie";
var CHECKIN_URL = "https://ikuuu.org/user/checkin";

// http-request 模式：$request 存在，说明是请求触发，抓 Cookie
if (typeof $request !== "undefined" && $request && $request.headers) {
  var headers = $request.headers;
  var cookie = headers["Cookie"] || headers["cookie"] || "";
  if (cookie && cookie.indexOf("uid=") !== -1) {
    $persistentStore.write(cookie, COOKIE_KEY);
    $notification.post("ikuuu 签到", "Cookie 获取成功", "已保存登录状态，每天 8:00 自动签到。");
  } else if (cookie) {
    $persistentStore.write(cookie, COOKIE_KEY);
    $notification.post("ikuuu 签到", "Cookie 已保存", "已保存登录状态，每天 8:00 自动签到。");
  }
  $done({});
} else {
  // cron 模式：执行签到
  var savedCookie = $persistentStore.read(COOKIE_KEY);
  if (!savedCookie) {
    $notification.post("ikuuu 签到", "签到失败", "没有找到登录 Cookie，请先用浏览器打开 ikuuu.org 登录一次。");
    $done();
  } else {
    $httpClient.post({
      url: CHECKIN_URL,
      headers: {
        "Cookie": savedCookie,
        "Accept": "application/json, text/javascript, */*; q=0.01",
        "X-Requested-With": "XMLHttpRequest",
        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
        "Referer": "https://ikuuu.org/user",
        "Origin": "https://ikuuu.org"
      },
      body: ""
    }, function (error, response, data) {
      if (error) {
        $notification.post("ikuuu 签到", "签到失败", "网络请求出错：" + error);
        $done();
        return;
      }
      try {
        var result = JSON.parse(data);
        var msg = result.msg || "签到完成";
        if (result.ret === 1) {
          $notification.post("ikuuu 签到成功", "", msg);
        } else {
          // ret 为 0 可能是已经签到过，也可能是 Cookie 失效
          if (msg.indexOf("已经") !== -1 || msg.indexOf("重复") !== -1) {
            $notification.post("ikuuu 签到", "今日已签到", msg);
          } else {
            $notification.post("ikuuu 签到", "签到未成功", msg + "（Cookie 可能过期了，请重新登录 ikuuu.org 抓取一次）");
          }
        }
      } catch (e) {
        $notification.post("ikuuu 签到", "签到失败", "服务器返回异常，Cookie 可能已过期，请重新登录 ikuuu.org 抓取一次。");
      }
      $done();
    });
  }
}
