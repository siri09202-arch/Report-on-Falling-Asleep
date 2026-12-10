# Cloudflare Web Push セットアップ

## 1. KV Namespaceを作成

```bash
cd cloudflare
npx wrangler login
npx wrangler kv namespace create PUSH_KV
```

表示された `id` を `wrangler.toml` の `REPLACE_WITH_KV_NAMESPACE_ID` に設定します。

## 2. VAPIDキーを生成

```bash
npx web-push generate-vapid-keys
```

生成された公開鍵と秘密鍵をWorkerのSecretに登録します。

```bash
npx wrangler secret put VAPID_PUBLIC_KEY
npx wrangler secret put VAPID_PRIVATE_KEY
```

公開鍵を入力している間は端末に表示されますが、秘密鍵は絶対に公開しないでください。

## 3. Workerを公開

```bash
npm install
npx wrangler deploy
```

デプロイ後のURL（例: `https://report-on-falling-asleep-push.<account>.workers.dev`）を控えてください。

## 4. 通知を登録

`subscribe.html?worker=https://...workers.dev` をブラウザで開き、通知を許可します。

## 動作

- Cronが5分ごとにスプレッドシートを確認
- 最新の報告が変わった場合だけ購読端末へWeb Pushを送信
- ブラウザを完全に閉じても通知が表示されます
- アプリアイコンのバッジ更新と通知タップ時のアプリ復帰にも対応

初回デプロイ後は、既存の最新報告を基準値として保存します。次回の変更時から通知されます。
