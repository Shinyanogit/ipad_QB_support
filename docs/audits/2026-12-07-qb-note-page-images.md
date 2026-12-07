# QB の出典ノートと振り返り画像の監査・修正

## 2026-12-07 引き継ぎ — QB Support 0.1.40

**GitHub と本番の状況**　[QB #3](https://github.com/Shinyanogit/ipad_QB_support/pull/3) を main にマージ済み（`ebff1336`、検証したPR先端 `450519ea`）。実機担当が helper #4 を Mac mini に反映して再起動し、応答・テストを確認。UW Support #3 は 1.7.94 をビルドして iPad へインストール済み。QB Support 自体の 0.1.39／0.1.40 の実機導入報告はまだない。今回の配布対象は QB のみ。QB 独自バックエンドへの変更はない。

| 追加で引き受けた作業 | 修正と判断 | 検証結果 |
|---|---|---|
| 旧保存先の遅延中に新しい画像を添付 | 0.1.39 は `storage.local` の読出しが3秒を超えると新規添付が失敗し、旧拡張の返事が遅いと既存PNGと同名になった。iPad では現行DBに保存し、同じDBから読み戻す。全保存先が応答したときは従来の連番を保持し、未応答の保存先があるときは元PNGのハッシュを名前に含め、既存の番号を空ける | WebKitGTK の配布版で修正前の2件を再現。修正後は通常、旧 storage.local の遅延、旧拡張の遅延、古いタブによる旧DBのブロックの4条件で通過。新旧PNGのバイト、2つの本文マーカー、通常時の連番を照合 |
| 保存と移行の確認 | 旧添付にSHAがない場合は元のPNGバイトから計算して受領確認する。現行DBへの書き込みと読み戻しが済んでから旧コピーを整理する | SHA欠落・不一致の応答では旧コピーを保持。元レコードのSHA欠落時は正しい受領と原本の一致を確認。ブラウザを終了し同じプロファイルを新プロセスで開いても、両方のPNGと保存本文を復元 |
| QB と UW と helper の接続 | QB のファイル入力から、UW 1.7.94 のページ中継・background の経路判定、helper #4 の実HTTP受信処理までを接続 | 一時保存先のPNGが入力とバイト一致し、保存本文にマーカーがあり、SHAの受領がQBに届いた。設問・拡張API・端末の接続は模擬、HTTP・DB・ディスク保存は実処理 |

型検査・既存テスト・Chrome/Safari 配布JSの一致を確認した。既存の出典併用試験では、UW 単独と QB 併用の検索入力・表示JPEGの照合値も一致（カード960px、全画面3840px）。この版での変更は添付の保存と旧データ移行であり、ノート画像の要求幅、検索設定、画像変換処理は前版と同じ。

**残る実機確認（Shinya／Gemini）**　QB 0.1.40 を iPad に上書き導入したら、テスト用の設問で振り返りの既存画像を表示し、新しい画像を1枚添付する。Safari を閉じて再度開き、本文と両方の画像を確認する。同じQBページで出典カードを開き、引用先と拡大表示を照合する。実機での導入版・結果・初回と再表示の所要時間をこの節と [CHANGELOG](../../CHANGELOG.md) に残す。

**追加試験の再現**　従来の再現方法に加え、テスト用の新しいプロファイルで `tests/reflection_attach_dom_test.html` を開く。条件は `?slow=none`、`?slow=local`、`?slow=background`、`?slow=blocked`。条件ごとに新しいプロファイルを使用する。local の成功後はブラウザを終了し、同じプロファイル・同じオリジンで `?resume=1` を開く。実HTTP中継の検証はQBルートから下記を実行し、表示されたローカルURLを新しいプロファイルで開く。終了は Ctrl+C。パスには各リポジトリの checkout を指定する。

```sh
python3 tests/serve_reflection_relay.py --uw ../UW_supporter --helper ../OpenAI_local_helper
```

## 0.1.39 のマージ時点

**0.1.39 時点**　[実装PR #1](https://github.com/Shinyanogit/ipad_QB_support/pull/1) は main にマージ済み（`9959bb00`、検証したPR先端 `1c82658d`）。0.1.39 の iPad への署名版導入、実データの読み戻しと体感速度は、実機記録待ち。

| 節目 | 巻き取った作業・採否 | 検証結果 |
|---|---|---|
| 経路の監査 | QBサイトの出典検索・ノート画像は同じページの UW Support＋helper が担当する。現行の併用構成を採用。QB 独自バックエンドに画像配信を追加する作業は不要 | WebKit の合成設問で UW 単独と両拡張の検索入力・表示JPEGが一致。選択肢 A・B 各1検索、出典欄1つ、カード960px・全画面3840px |
| QB 固有の修正 | 振り返り本文・添付を保存先ごとに並行で読み、届いたものから表示。旧記録の更新順、編集内容とカーソル、画像受領SHAを保護。問題コピーと検索用の入力から両拡張のノート表示を除外 | 型検査・既存テスト、Chrome/Safari 配布JS一致、WebKitの4ケースをマージ直前に再確認。旧本文・元PNGの遅延復元、設問切替、編集後の保存・読み戻し、受領SHA欠落・不一致時の旧コピー保持が合格 |

当時残った実機確認とその後の追加検証は、冒頭の 0.1.40 の節で更新している。

Gemini（Antigravity）がアイデア・たたき台・簡易検証を担当し、修正・実装・回帰検証とマージ可能なPRは実装担当（ChatGPT）が引き受ける。実機での配備と確認は Shinya／Gemini が担当する。今回の QB 実装と併用検証は完了。検索トークン削減は別担当。以後は作業を引き受けた時、採否や検証結果が決まった時、マージ時、各端末への配備・切り戻し時に、この節と変更履歴を更新する。日時（JST）、対象の版・端末、確認した操作と結果、次の作業と担当を残す。 [変更履歴](../../CHANGELOG.md)

## 0.1.39 の実装と採用判断

2026-12-07。QB Support と UW Support を併用する構成で検証した。QBサイトの「総まとめとノートで確認」は UW Support が担当し、画像を OpenAI_local_helper から取得する。UW の修正は main `9c56bddc`、helper の修正は main `6c242f4e` に入った。検証で使用した UW の表示・検索・QBアダプターと helper の Python ソース29ファイルを、これらのコミットの Git blob と照合した。QB 独自バックエンドはチャット・認証など、QB の振り返りはローカルの保存データを扱う。[UW の修正](https://github.com/Shinyanogit/UW_supporter/pull/3)・[helper の修正](https://github.com/Shinyanogit/OpenAI_local_helper/pull/4)

| 引き取った作業 | 変更内容 | 検証結果 |
|---|---|---|
| 振り返りの最初の表示 | ページDB、旧拡張、旧ローカル保存先を並行で読み、取得した本文と添付を先に表示する。本文は更新日時で選び、編集開始後に届く画像は該当マーカーだけを更新する | WebKitGTK 2.54.3 の合成問題で、旧保存先の応答を保留したまま本文と現行PNGを61 msで表示。旧本文を返すと76 msで編集可能になった（いずれも拡張の読込み開始から、同一試行）。1.6秒以上遅らせた旧拡張のPNGも、入力とカーソル位置を保ったまま表示し、拡大表示の data URL は保存値と一致した |
| 旧データと編集中の本文の保護 | 本文の読出し途中は自動保存しない。3秒を過ぎた場合は他の保存先を待ち続けるか、取得済みの本文で編集を始められる。後者はページDBに保存し、未確認の旧記録への書き戻しを省く。模試の旧IDには既存の帰属確認を先に適用する | 現行DBより新しい旧本文、旧保存先だけの本文と添付、問題切替後の遅延応答、読み戻した本文と作成日を確認。通常編集と、旧保存先が応答しない状態からの編集を試験した |
| mini への画像同期 | 同期対象の問題を列挙する段階で、現行・旧DBとも `getAllKeys()` を使う。画像は処理中の問題ごとに読む。受領応答のSHAが欠けている場合も旧コピーを保持する | 6 MB の添付を入れ、値の一括読出しと値カーソルを失敗させても両DBのキーを取得できた。同時追加、旧名との衝突、古いタブがDB更新を止めている場合の既存試験も合格。中継の応答を模擬し、正しいSHAの画像だけがページDBに残って旧コピーから除かれ、SHAの欠落・不一致時は旧コピーが残ることを確認。本文のない問題の添付も同期対象に入った |
| 出典が問題入力に混入する問題 | QBの問題本文・選択肢・画像・画像の代替テキストを取り出すときに両拡張の表示領域を除外する。問題本文の抽出ではDOMを複製せず、ノート画像を含む部分木を読み飛ばす | 本物の問題画像4枚の間に出典画像を挿入し、選択肢内にも引用文を追加した。問題本文、選択肢、4枚のURLと順序、タグが挿入前と一致した |
| 併用時の出典ノート | UW の既存検索とページビューアを利用する | 同じ回答済み設問で、UW単独・両拡張とも検索は A と B 各1回、出典欄1つ、総まとめのカード画像1回。カード幅960・全画面幅3840を要求。要求IDを除く検索本文、引用見出し、カードへの合成JPEGを合わせた SHA-256 が両構成で `2f048b26a58e411112f4f78a831ca554616ee33e115fb2821f4d6ead21047818` に一致し、全画面のJPEGも応答バイトと一致した |

UW の既存ブラウザ試験は QB の通常・Safari設定の両方で通った。総まとめ・Vital・QAssistの表示順、見開き、引用リンク、回答後の出典表示を含む。UWorld の表示と全画面試験も通った。helper では画像・検索関連64テストが通り、変更前後に個別生成したJPEGが15/15件でバイト一致した。合成の検索例は既定・strictとも選択肢別の結果が一致した。この検索比較ではセマンティック索引を利用できず、PDFの試験環境は PyMuPDF 1.26.6（プロジェクト指定は1.27以上）だった。検索トークン削減の実装は対象外とした。

**提案の既定有効化は保留。** UW の永続キャッシュ試験版は、実 IndexedDB でも再検証後の復元・タグ変更・拒否応答・36行上限を確認した。helper の先読み試験版は関連69テストが通った。両試験版のPRは比較先を main に更新し、付け替え前後で対象ファイルと内容が一致することを確認した。物理 iPad の Safari 終了・再起動、稼働中の mini で検索と手書き同期が重なったときの待ち時間、署名ビルドの端末導入は未検証。上記のミリ秒値は実機性能の推定には使わない。[永続キャッシュの試験版](https://github.com/Shinyanogit/UW_supporter/pull/4)・[先読みの試験版](https://github.com/Shinyanogit/OpenAI_local_helper/pull/5)

### 再現方法

QB ルートで TypeScript の型検査・既存テスト・ビルドを行い、ローカルHTTPでブラウザ用のHTMLを開く。監査では esbuild-wasm 0.23.0 を使用し、修正前の配布バンドルをバイト単位で再生成できることを先に照合した。修正後も Chrome/Safari の content.js が同一であることを確認した。

```sh
npm run typecheck
npm test
npm run build
npx esbuild src/core/qbDom.ts --bundle --format=iife --global-name=QBQuestion --outfile=tests/_qbdom.js
npx esbuild src/lib/pageImageDb.ts --bundle --format=iife --global-name=PageImg --outfile=tests/_pageimg.js
```

QB と UW_supporter のチェックアウトを同じ親ディレクトリに置き、親から `python3 -m http.server --bind 127.0.0.1 8000` を起動する。QB の `tests/reflection_loading_dom_test.html`、`tests/reflection_relay_dom_test.html`、`tests/page_image_db*_dom_test.html`、`tests/image_db_dom_test.html` は画面に PASS/FAIL を出す。`tests/notes_coexistence_dom_test.html?mode=uw` と同ページのクエリなしの結果を比較する。UW のディレクトリ名が異なる場合は `uw` パラメーターで指定できる。UW の `tests/qb_adapter_dom_test.html` は縦向き相当の初期表示から開始し、同じHTMLの `?safari` と `tests/uworld_extras_dom_test.html` も確認した。ブラウザ試験の設問・検索結果・helper応答は合成データで、テスト用の新しいブラウザプロファイルを使用した。

## 修正前（0.1.38）の経路と監査記録

| 利用者に見えるもの | 基準コミットでの経路 | 移植判断 |
|---|---|---|
| 解説の「総まとめとノートで確認」 | QBサイトに同居する **UW Support** の Safari manifest が `qb_adapter.js` と `content.js` を注入する。UW の `renderSoumatomePanel` の QB 分岐が総まとめ・Vital・QAssist を選び、UW のページ取得処理が OpenAI_local_helper に問い合わせる。QB の振り返り欄がまだ無くても、出典欄は解説を目印に挿入できる | この構成は、該当する UW と helper を配備すれば前回の修正の恩恵を受ける。独立した QB 拡張内に二組目のパネル・検索・先読みを作る必要はない |
| 「振り返り」の添付と拡大表示 | **QB Support** が問題IDでローカル保存した PNG を読み、同じ data URL をプレビューと拡大表示に使う。iPad の保存データは UW のメッセージ中継を通じて mini に複製される。通常表示はその返事を待たない | 遅延の対策箇所はローカル読出しと UI。helper の `ifTag`、PDF の見開き、全画面の再ラスタライズはこの経路にない |
| 問題についてチャットに添付する画像 | QB Support が問題DOMの画像URLを列挙し、最大4枚を順に取得してチャット入力にする。認証した独自バックエンドにはチャットを送信できる。バックエンドのルートには4種類のノートページ画像 API も `/notes/search-choices` もない | ノート閲覧機能を QB 単体で提供する場合は、検索結果とページをどこから取得するかを決める必要がある。現行の振り返り中継は保存専用 |

根拠は [UW の Safari manifest](https://github.com/Shinyanogit/UW_supporter/blob/85775e68bda716f59a7d39c926db09f817991141/safari/manifest.template.json#L69-L84)、[UW の QB 用パネル](https://github.com/Shinyanogit/UW_supporter/blob/85775e68bda716f59a7d39c926db09f817991141/content.js#L4657-L4691)、[QB の保存中継](../../src/content.ts#L4012-L4056)、[QB のチャット入力](../../src/content.ts#L3321-L3333)、[独自バックエンドのルート](../../backend/src/index.ts)。

## QB 単体で再現した遅延

修正前の main `f0f8b7f` の配布版 `extension/content.js` から実際の `loadReflectionDataForContext` と配下の関数を読み込み、外側のストレージとメッセージ応答だけを模擬した。実装のタイマーをそのまま使い、同一問題の本文と画像の読出しがいつ完了するかを確認した。

| 応答条件 | 結果 |
|---|---|
| 現行ページDBに画像あり。旧 background のみ無応答 | 本文と画像がそろって返ったのは約 **1.51秒後**。現行の画像は最初から取得可能だった |
| 現行ページ画像の読出しと旧 background がともに無応答。本文は取得可能 | 約 **4.51秒後** に本文と空の画像集合が返った。3秒と1.5秒の期限が順番に効いた |
| 旧 `storage.local.get` が無応答。現行ページDBは正常 | 200ms の観測中に現行本文・画像のどちらも読出しを開始しなかった。この最初の待機にはコード上の期限がない |
| 旧 `storage.local` のみに本文・画像あり。他の保存先は応答 | 旧データの本文と画像1件を取得した。互換経路を取り除くとこのケースを失う |

`syncReflectionPanel` は本文と画像の両方を待ってから欄を挿入する。本文と画像は並列だが、各読出しはまず旧 `storage.local` を待つ。画像側はその後、ページDB（現行と旧DBをマージ）、旧 background の順に待つ。表示経路の遅延を解消するには、現行・互換読出しを独立して開始し、欄・利用可能な画像を先に描画する。遅れて返る旧データでは、問題IDと表示世代を照合し、入力中の本文・カーソルを維持する。本文の復元が済む前に空の内容を自動保存しない。既存の画像優先順は「現行ページDB → 旧ページDB → 旧 background → storage.local」。本文は更新時刻で選ぶ。[パネルの生成](../../src/content.ts#L5932-L5974)・[読出しと優先順](../../src/content.ts#L4244-L4275)・[ページDBの統合](../../src/lib/pageImageDb.ts#L158-L166)

バックグラウンド同期にも別の負荷候補がある。欄の挿入から8秒後に予約する backfill は、UW が応答すると、問題キーを列挙するために現在・旧DBの画像レコード全体（base64 本体を含む）をカーソルで読み、その後、各問題の画像を再読込する。保存件数が増えた場合は、キーだけの列挙と必要な本文の取得を分ける余地がある。これは最初の欄を表示するための同期的な待機ではない。既存の移行では mini の確認とページDBからのバイト・SHAの読み戻しを経て旧保存領域を整理する。この確認を維持する。[backfill](../../src/content.ts#L4058-L4107)・[画像の全件走査](../../src/lib/pageImageDb.ts#L109-L121)

## 初回監査で挙げた確認項目（0.1.38）

1. **出典パネルの担当を一つにする。** 両拡張が有効な状態で正答を表示し、パネル数・検索ジョブ数・同じページと幅の要求数を数える。QB 単体を要件とする場合は UW を無効にした状態でも検証する。既存の mini の資料を表示するなら、その資料と手書き履歴への認可済み読取経路が必要。Cloud Run に PDF、手書き、mini の資格情報があるとは仮定しない。
2. **ページ取得の契約は共有できる。** 資料種別・巻・元のページ番号またはID・進行方向・実幅をキーにする。同じ進行中の要求をまとめる。現在の版と幅に対するタグで検証し、更新時は原本のJPEGとリンク先メタデータをまとめて反映する。タグがない場合は期限後に取り直す。低解像度応答は高解像度キャッシュに保存しない。画質はパネル・全画面の双方でデコード後のJPEGバイトを比較する。
3. **振り返り画像の保存仕様を分ける。** 振り返りはユーザーが作成した記録で、再生成可能なノート画像の LRU 削除対象にできない。既存の添付処理は小さいPNGをそのまま扱い、その他は条件により長辺2400pxまで縮小してPNGにする。ノート画像をここに通すと「元の画質・JPEGバイトを維持」の条件を満たせない。既存添付の保存後SHAとデータURL、旧版のみの添付、同名衝突、miniへの複製を確認する。[変換](../../src/content.ts#L5205-L5246)・[保存後の確認](../../src/content.ts#L5328-L5363)
4. **ノートを挿入しても検索・チャットの入力を変えない。** QB の問題画像収集は問題コンテナの `img` を列挙して先頭4枚に制限する。除外対象にはUWの出典パネルが明記されていない。問題コンテナ内に注入画像を混ぜた合成例では、問題画像4枚のうち1枚が押し出された。実データの送信や全レイアウトでの発生を示すものではない。ノートを問題画像から除外し、同じ設問でパネル有無による選択肢・順序・引用範囲・画像列の一致を確認する。[画像の選択](../../src/core/qbDom.ts#L339-L360)
5. **性能を表示段階別に測る。** QB単独・両拡張・必要に応じてUW単独を比較し、解答から引用確定、引用確定から最初の画像、全画面の本来の解像度、振り返りの本文・添付表示までを別々に計測する。同じ資料・幅で転送量、タブ復帰、手書き追加・ページ移動、旧ストレージが遅い場合を確認する。永続画像キャッシュと検索後の先読みは旧提案の計測値を流用せず、iPadでの振り返り保存とminiの同期を同時に試す。

初回監査時点で既存の `npm test` は合格（コピー文面のテスト）。上のストレージ試験は合成応答による配布コードの検証。実機Safari、個人のノート、稼働中のCloud Run、Geminiの未公開差分は対象外。検索のトークン最適化には変更を加えていない。

<details><summary>修正前の再現手順（Node、f0f8b7f のリポジトリ直下で実行）</summary>


```sh
node --input-type=module <<'JS'
import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {performance} from 'node:perf_hooks';

const code=fs.readFileSync('extension/content.js','utf8');
const source=name=>{
  const m=code.match(new RegExp('^  (?:async )?function '+name+'\\([^]*?^  }','m'));
  assert.ok(m,name);
  return m[0];
};
const names=['getReflectionImageStorageKey','imagesInExtensionDb','getManifest','storageGet','loadReflectionStore','normalizeReflectionStore','loadReflectionRecord','normalizeReflectionImageStore','imageStoreMessage','loadReflectionImageStore','withStepTimeout','loadReflectionDataForContext'];
const never=()=>new Promise(()=>{});
const key='123',prefix='qb_support_reflection_images_v1:', records='qb_support_reflections_v1';
const img={questionId:key,imageName:'QB_123_reflection_1.png',imageDataUrl:'data:image/png;base64,iVBORw0KGgo=',sha256:'test'};
const rec={questionId:key,reflection:'text',updatedAt:'2026-12-07'};
async function trial(label,{legacyHangs=false,pageHangs=false,backgroundHangs=false,oldOnly=false}={}){
  const calls=[];
  const hit=(op,value)=>{calls.push(op);return value};
  const local={get:k=>hit(k===records?'localRecord':'localImage',legacyHangs?never():Promise.resolve(oldOnly?{[k]:k===records?{[key]:rec}:{[img.imageName]:img}}:{}))};
  const env=vm.createContext({
    window:{setTimeout,clearTimeout},console:{warn(){}},
    webext:{storage:{local},runtime:{getManifest:()=>({permissions:['storage']})}},
    QB_REFLECTION_STORAGE_KEY:records,QB_REFLECTION_IMAGE_STORAGE_PREFIX:prefix,
    pageRecordGet:()=>hit('newRecord',Promise.resolve(oldOnly?undefined:rec)),
    pageImagesGet:()=>hit('pageImage',pageHangs?never():Promise.resolve(oldOnly?{}:{[img.imageName]:img})),
    sendRuntimeMessage:()=>hit('oldBackground',backgroundHangs?never():Promise.resolve({ok:true,store:{}}))
  });
  vm.runInContext('var lastImageSources=null;'+names.map(source).join('\n'),env);
  const start=performance.now();
  const pending=env.loadReflectionDataForContext({questionId:key});
  const out=legacyHangs?await Promise.race([pending,new Promise(r=>setTimeout(()=>r('pending'),200))]):await pending;
  const ms=Math.round(performance.now()-start);
  console.log(label,ms,JSON.stringify(calls),out==='pending'?'pending':[out[0]?.reflection, Object.keys(out[1]).length]);
  if(legacyHangs){assert.equal(out,'pending');assert.deepEqual(calls,['localRecord','localImage']);return;}
  assert.equal(out[0].reflection,'text');
  assert.equal(Object.keys(out[1]).length,pageHangs?0:1);
  if(backgroundHangs) assert.ok(ms>=(pageHangs?4450:1450));
}
await Promise.all([trial('all ready'),trial('current ready, background silent',{backgroundHangs:true}),trial('page and background silent',{pageHangs:true,backgroundHangs:true}),trial('storage.local silent',{legacyHangs:true}),trial('legacy only',{oldOnly:true})]);

const refs = vm.createContext({ URL, SELECTORS: {options: '.multiple-answer-options li, .single-answer-options li'} });
vm.runInContext(source('extractQuestionImageUrls'),refs);
const makeImg = (src,ancestors=[])=>({getAttribute:key=>key==='src'?src:null,closest:selector=>ancestors.includes(selector)?{}:null});
const srcUrl='data:image/jpeg;base64,AA==';
const urls=refs.extractQuestionImageUrls({querySelectorAll:()=>[
  makeImg('/exam/scan1.png'),makeImg(srcUrl,['[data-uw-support-qb-soumatome]']),makeImg('/exam/scan2.png'),makeImg('/exam/scan3.png'),makeImg('/exam/scan4.png')
]},'https://qb.medilink-study.com/synthetic');
assert.equal(urls[1],srcUrl);assert.equal(urls.length,4);assert.ok(!urls.some(x=>x.endsWith('scan4.png')));
console.log('snapshot fixture',urls.map(x=>x.startsWith('data:')?'injected page image':x.split('/').at(-1)).join(', '));
JS
```

</details>
