// 学习示例脚本：一个文件，三种触发方式，靠判断全局变量区分
// - 定时任务触发：没有 $request
// - 请求脚本触发：有 $request，没有 $response
// - 响应脚本触发：$request 和 $response 都有
// 每一行都带注释，改着玩，改坏了删掉重装就行

// argument=[{notify_on},{greeting}] 传进来的参数在这里读
// Loon 里 $argument 可能是数组，也可能是字符串，两种都兜住
function readArgs() {
  if (typeof $argument === "undefined") return [];
  if (Array.isArray($argument)) return $argument;
  try {
    var parsed = JSON.parse($argument);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch (e) {
    return [$argument];
  }
}

var args = readArgs();

if (typeof $request === "undefined") {
  // ── 定时任务（cron）──────────────────────────────
  // 参数顺序和插件里 argument=[{notify_on},{greeting}] 一致
  var notifyOn = args[0] !== false && args[0] !== "false";
  var greeting = args[1] || "你好";

  // $persistentStore 是插件自己的小仓库，关掉 Loon 也不会丢
  var count = parseInt($persistentStore.read("learning_count") || "0", 10) + 1;
  $persistentStore.write(String(count), "learning_count");

  if (notifyOn) {
    // $notification.post(标题, 副标题, 正文)
    $notification.post("学习打卡", greeting, "这是第 " + count + " 次定时触发");
  }
  console.log("cron 触发，第 " + count + " 次");
  $done({});
} else if (typeof $response === "undefined") {
  // ── 请求脚本（http-request）──────────────────────
  // 这里能看到 $request.url / $request.method / $request.headers
  // $done({}) = 原样放行；$done({headers: {...}}) = 改完再放行
  console.log("看到请求: " + $request.method + " " + $request.url);
  $done({});
} else {
  // ── 响应脚本（http-response）─────────────────────
  // requires-body=true 时 $response.body 才是响应内容
  // 示例只打印状态码和内容长度，原样返回，不改任何东西
  var body = $response.body || "";
  console.log("看到响应: 状态码 " + $response.status + "，长度 " + body.length);

  // 想练改 JSON 的话，把下面几行取消注释（只对自己的测试接口练）：
  // try {
  //   var obj = JSON.parse(body);
  //   obj.learning = "我改的";
  //   $done({ body: JSON.stringify(obj) });
  // } catch (e) {
  //   $done({});
  // }

  $done({});
}
