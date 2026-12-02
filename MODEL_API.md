# 聪读：翻译与问答模型接口

## 配置

界面“模型设置”支持五个服务预设：ChatGPT 套餐登录、DeepSeek 官方 API、本地模型、GPT / OpenAI 官方 API、自定义 API。

```json
{
  "provider": "openai",
  "apiMode": "responses",
  "baseUrl": "https://api.openai.com/v1",
  "model": "gpt-6.1-sol",
  "translationModel": "",
  "qaModel": "",
  "maxOutputTokens": 8192,
  "target": "简体中文",
  "allowRemote": true
}
```

`translationModel` 与 `qaModel` 在“高级模型选项”中配置；为空则回退到 `model`。模型名称必须是服务账户实际有权调用的文本模型。一个服务配置共用地址和密钥。

密钥单独加密保存，不属于此公开配置，也不回传给渲染界面。更换服务或地址会清除旧密钥。官方 OpenAI 与 DeepSeek 预设固定各自官方地址，第三方地址必须使用自定义预设。

DeepSeek 预设固定 `https://api.deepseek.com/v1` 与 Chat Completions 协议，默认 `deepseek-flash`，可改用账户可用的其他模型（如 `deepseek-v4-pro`）。`GET /v1/models` 用于“保存并测试连接”，生成走 `POST /v1/chat/completions`，两者都带 Bearer 密钥；界面与校验层都拒绝非官方地址。

## 内部接口

`electron/models.mjs` 中的 `ModelClient` 接受获取配置、获取密钥与 HTTP transport 三个依赖，向业务层提供统一接口：

```js
await client.models();
await client.completion(messages, requestId, 'translation');
await client.completion(messages, requestId, 'qa');
client.cancel(requestId);
```

主进程默认注入 Electron `net.fetch`，遵循系统网络代理；测试注入模拟 transport，不需要真实密钥或额度。翻译与问答业务不需要了解具体服务协议。

## Responses 协议

`POST {baseUrl}/responses`：系统消息合并为 `instructions`，对话消息放入 `input`，设置 `store:false` 和 `max_output_tokens`。不发送可能不被某些 GPT 模型支持的 temperature 参数。

返回值从 `output` 数组内 `type: message` 的 `content` 数组中提取 `type: output_text` 文本，忽略 reasoning 项。`status: incomplete` 或失败结果不会作为成功译文写入缓存。

## Chat Completions 协议

`POST {baseUrl}/chat/completions`：发送 `model`、`messages`、`max_tokens`、`temperature` 与 `stream:false`。返回文本读取 `choices[0].message.content`。返回长度截断状态时提示用户调整输出长度。

翻译时按字符上限把长段落切成句组（默认 520 字符，句子边界优先，超长单句再按空格硬切），逐组请求后按原文顺序合并；短段落仍一次请求。缓存键使用整段原文，分段不产生碎片缓存。

两种协议均通过 `GET {baseUrl}/models` 读取模型列表，按需使用 Bearer 密钥认证。地址、模型、协议、目标语言及原文共同区分翻译缓存。

官方依据：[文本生成](https://developers.openai.com/api/docs/guides/text)、[认证与接口概览](https://developers.openai.com/api/reference/overview)。

## ChatGPT 套餐授权

`electron/chatgpt-auth.mjs` 独立管理 OAuth PKCE、一次性 state/nonce、签名 ID token 校验、稳定主机 ID、分账户注册、令牌续期与退出。主进程通过系统加密持久化完整凭据集合；界面只收到邮箱、注册 ID 与连接状态，不接触令牌。

首次注册使用 `dynamic_agent_client` 与 `agent_name_hint=聪读`；回调中的真实 client ID 与身份关联保存，后续登录复用。回调监听 `127.0.0.1` 的临时端口，路径固定 `/auth/callback`。校验 issuer、audience、签名、有效期与 nonce，并确认返回身份与选中的已保存注册一致。授权仅获身份权限时保留登录，但禁止套餐推理。

套餐模型通过同一授权请求官方 `/v1/models`，读取 `models` 列表，仅显示 `visibility:list` 项的 display_name，提交 slug。主进程将模型统一为 `{id,name}` 供界面使用；其他 API 的 `data[].id` 也转为同一结构。

套餐生成使用官方 `/v1/responses`，必须 `store:false`、`stream:true`，不发送该通路不支持的 `max_output_tokens`、temperature 等字段。流式消费必须收到 `response.completed` 才作为成功结果；失败、额度错误、不完整或中断均不会把部分文本当成成功译文。账户身份加入译文缓存键。

续期按每个会话串行执行，一并替换轮换后的 access/refresh token。退出等待正在执行的续期，再撤销最新 refresh token，最后清除令牌，避免退出后被并发续期恢复。保留账户/client 映射与主机标识；不读取或复用 Codex 凭据。

官方依据：[注册和登录](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)、[账户与会话](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions)、[预览限制](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)。

## 验证边界

0.3 的登录与模型适配器使用本地模拟服务、真实签名测试 JWT 和桌面界面验证，覆盖 API 两种协议及 ChatGPT 套餐流式通路。未登录真实 ChatGPT 账户，也未提供真实 OpenAI API 密钥；未验证实际账户资格、可用额度和真实模型回答质量。

0.3.6 新增的 DeepSeek 预设由桌面流程测试把官方域名重定向到本地模拟服务，验证了预填地址、只读锁定、Chat Completions 协议、默认模型与 Bearer 密钥头。未使用真实 DeepSeek 密钥，账户余额、限流阈值与真实生成质量仍需自行确认。
