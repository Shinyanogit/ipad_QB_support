# QBオンラインでのノート画像表示と QB Support への移植判断

2026-12-07、`Shinyanogit/ipad_QB_support` の main `f0f8b7f`（0.1.38）を基準に読んだ。TypeScript、配布バンドル、両方の manifest、独自バックエンドのソースと dist、保存・移行テストを照合した。対象コミットでは `extension/content.js` と `safari/extension/content.js` は同一の Git blob だった。Gemini の移植作業と独立した監査記録。以下の時間は合成試験のもので、実機の体感速度を測ったものではない。

## QB の画面に並ぶ3種類の画像

| 利用者に見えるもの | 基準コミットでの経路 | 移植判断 |
|---|---|---|
| 解説の「総まとめとノートで確認」 | QBサイトに同居する **UW Support** の Safari manifest が `qb_adapter.js` と `content.js` を注入する。UW の `renderSoumatomePanel` の QB 分岐が総まとめ・Vital・QAssist を選び、UW のページ取得処理が OpenAI_local_helper に問い合わせる。QB の振り返り欄がまだ無くても、出典欄は解説を目印に挿入できる | この構成は、該当する UW と helper を配備すれば前回の修正の恩恵を受ける。独立した QB 拡張内に二組目のパネル・検索・先読みを作る必要はない |
| 「振り返り」の添付と拡大表示 | **QB Support** が問題IDでローカル保存した PNG を読み、同じ data URL をプレビューと拡大表示に使う。iPad の保存データは UW のメッセージ中継を通じて mini に複製される。通常表示はその返事を待たない | 遅延の対策箇所はローカル読出しと UI。helper の `ifTag`、PDF の見開き、全画面の再ラスタライズはこの経路にない |
| 問題についてチャットに添付する画像 | QB Support が問題DOMの画像URLを列挙し、最大4枚を順に取得してチャット入力にする。認証した独自バックエンドにはチャットを送信できる。バックエンドのルートには4種類のノートページ画像 API も `/notes/search-choices` もない | ノート閲覧機能を QB 単体で提供する場合は、検索結果とページをどこから取得するかを決める必要がある。現行の振り返り中継は保存専用 |

根拠は [UW の Safari manifest](https://github.com/Shinyanogit/UW_supporter/blob/85775e68bda716f59a7d39c926db09f817991141/safari/manifest.template.json#L69-L84)、[UW の QB 用パネル](https://github.com/Shinyanogit/UW_supporter/blob/85775e68bda716f59a7d39c926db09f817991141/content.js#L4657-L4691)、[QB の保存中継](../../src/content.ts#L4012-L4056)、[QB のチャット入力](../../src/content.ts#L3321-L3333)、[独自バックエンドのルート](../../backend/src/index.ts)。

## QB 単体で再現した遅延

配布版 `extension/content.js` から実際の `loadReflectionDataForContext` と配下の関数を読み込み、外側のストレージとメッセージ応答だけを模擬した。実装のタイマーをそのまま使い、同一問題の本文と画像の読出しがいつ完了するかを確認した。

| 応答条件 | 結果 |
|---|---|
| 現行ページDBに画像あり。旧 background のみ無応答 | 本文と画像がそろって返ったのは約 **1.51秒後**。現行の画像は最初から取得可能だった |
| 現行ページ画像の読出しと旧 background がともに無応答。本文は取得可能 | 約 **4.51秒後** に本文と空の画像集合が返った。3秒と1.5秒の期限が順番に効いた |
| 旧 `storage.local.get` が無応答。現行ページDBは正常 | 200ms の観測中に現行本文・画像のどちらも読出しを開始しなかった。この最初の待機にはコード上の期限がない |
| 旧 `storage.local` のみに本文・画像あり。他の保存先は応答 | 旧データの本文と画像1件を取得した。互換経路を取り除くとこのケースを失う |

`syncReflectionPanel` は本文と画像の両方を待ってから欄を挿入する。本文と画像は並列だが、各読出しはまず旧 `storage.local` を待つ。画像側はその後、ページDB（現行と旧DBをマージ）、旧 background の順に待つ。表示経路の遅延を解消するには、現行・互換読出しを独立して開始し、欄・利用可能な画像を先に描画する。遅れて返る旧データでは、問題IDと表示世代を照合し、入力中の本文・カーソルを維持する。本文の復元が済む前に空の内容を自動保存しない。既存の画像優先順は「現行ページDB → 旧ページDB → 旧 background → storage.local」。本文は更新時刻で選ぶ。[パネルの生成](../../src/content.ts#L5932-L5974)・[読出しと優先順](../../src/content.ts#L4244-L4275)・[ページDBの統合](../../src/lib/pageImageDb.ts#L158-L166)

バックグラウンド同期にも別の負荷候補がある。欄の挿入から8秒後に予約する backfill は、UW が応答すると、問題キーを列挙するために現在・旧DBの画像レコード全体（base64 本体を含む）をカーソルで読み、その後、各問題の画像を再読込する。保存件数が増えた場合は、キーだけの列挙と必要な本文の取得を分ける余地がある。これは最初の欄を表示するための同期的な待機ではない。既存の移行では mini の確認とページDBからのバイト・SHAの読み戻しを経て旧保存領域を整理する。この確認を維持する。[backfill](../../src/content.ts#L4058-L4107)・[画像の全件走査](../../src/lib/pageImageDb.ts#L109-L121)

## Gemini の移植で確認すること

1. **出典パネルの担当を一つにする。** 両拡張が有効な状態で正答を表示し、パネル数・検索ジョブ数・同じページと幅の要求数を数える。QB 単体を要件とする場合は UW を無効にした状態でも検証する。既存の mini の資料を表示するなら、その資料と手書き履歴への認可済み読取経路が必要。Cloud Run に PDF、手書き、mini の資格情報があるとは仮定しない。
2. **ページ取得の契約は共有できる。** 資料種別・巻・元のページ番号またはID・進行方向・実幅をキーにする。同じ進行中の要求をまとめる。現在の版と幅に対するタグで検証し、更新時は原本のJPEGとリンク先メタデータをまとめて反映する。タグがない場合は期限後に取り直す。低解像度応答は高解像度キャッシュに保存しない。画質はパネル・全画面の双方でデコード後のJPEGバイトを比較する。
3. **振り返り画像の保存仕様を分ける。** 振り返りはユーザーが作成した記録で、再生成可能なノート画像の LRU 削除対象にできない。既存の添付処理は小さいPNGをそのまま扱い、その他は条件により長辺2400pxまで縮小してPNGにする。ノート画像をここに通すと「元の画質・JPEGバイトを維持」の条件を満たせない。既存添付の保存後SHAとデータURL、旧版のみの添付、同名衝突、miniへの複製を確認する。[変換](../../src/content.ts#L5205-L5246)・[保存後の確認](../../src/content.ts#L5328-L5363)
4. **ノートを挿入しても検索・チャットの入力を変えない。** QB の問題画像収集は問題コンテナの `img` を列挙して先頭4枚に制限する。除外対象にはUWの出典パネルが明記されていない。問題コンテナ内に注入画像を混ぜた合成例では、問題画像4枚のうち1枚が押し出された。実データの送信や全レイアウトでの発生を示すものではない。ノートを問題画像から除外し、同じ設問でパネル有無による選択肢・順序・引用範囲・画像列の一致を確認する。[画像の選択](../../src/core/qbDom.ts#L339-L360)
5. **性能を表示段階別に測る。** QB単独・両拡張・必要に応じてUW単独を比較し、解答から引用確定、引用確定から最初の画像、全画面の本来の解像度、振り返りの本文・添付表示までを別々に計測する。同じ資料・幅で転送量、タブ復帰、手書き追加・ページ移動、旧ストレージが遅い場合を確認する。永続画像キャッシュと検索後の先読みは旧提案の計測値を流用せず、iPadでの振り返り保存とminiの同期を同時に試す。

既存の `npm test` は合格（コピー文面のテスト）。上のストレージ試験は合成応答による配布コードの検証。実機Safari、個人のノート、稼働中のCloud Run、Geminiの未公開差分は対象外。検索のトークン最適化には変更を加えていない。

<details><summary>配布コードを用いた再現手順（Node、リポジトリ直下で実行）</summary>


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
