# cc-immerse

[![release](https://img.shields.io/github/v/release/kohey127/cc-immerse)](https://github.com/kohey127/cc-immerse/releases/latest)
[![license](https://img.shields.io/github/license/kohey127/cc-immerse)](LICENSE)
[![validates](https://raw.githubusercontent.com/karanb192/awesome-claude-code-mods/main/badges/kohey127--cc-immerse--cc-immerse-validates.svg)](https://mods.aidojo.si/mods/kohey127--cc-immerse--cc-immerse/)

[English](README.md) | 日本語 | [简体中文](README.zh-CN.md)

**Claude Code で仕事をしながら、語学が身につく。**

画像は、母語が日本語、学習中の言語が英語の場合です。22 言語から好きな 2 つを設定できます。

![日本語で質問し、英語で返信を読み、クリックで日本語を確認する](assets/ja-en/hero.gif)

自分の言葉で質問する。学んでいる言語で返信を読む。詰まったらクリックする。

## どちらの言語で打ってもいい

![日本語には英訳が、英語には添削が出る](assets/ja-en/typing.gif)

日本語で打つと、英語でどう言うかが出ます。英語で打つと、添削が出ます。切り替えは要りません。

## 自分のペースで進める

**レベル 1。** Claude とは日本語で話します。英語はクリックで開きます。

![レベル 1](assets/ja-en/level-1.png)

**レベル 2。** 同じく日本語で話し、英語が横に並びます。

![レベル 2](assets/ja-en/level-2.png)

**レベル 3。** Claude とは英語で話します。日本語が横に並びます。

![レベル 3](assets/ja-en/level-3.png)

**レベル 4。** 英語だけ。日本語はクリックで開きます。

![レベル 4](assets/ja-en/level-4.png)

## 意味は落ちない

翻訳は、言いたかったことを取りこぼすことがあります。だから、翻訳だけが Claude に届くことはありません。

| レベル | Claude に届くもの |
| --- | --- |
| 1、2 | あなたが打ったそのまま |
| 3、4 | 英語にしたものがメッセージとして届き、あなたが打った言葉が横に添えられる |

```
What is the build status?            ← メッセージ(英語)
<original-message language="Japanese">
ビルドの状態は？                       ← あなたが打った言葉。そのまま添えられる
</original-message>
```

2 つが食い違うとき、Claude はあなたの言葉のほうに従います。わざと間違えた英訳を添えて試したところ、3 回中 3 回、元の言葉に従いました。英語で打ったものは打ったまま送られます。添削はあなたにだけ見え、Claude には届きません。

## 設定は 1 画面

![/immerse: 設定ごとに番号つきの行、いまのレベルのプレビュー](assets/ja-en/settings.gif)

`/immerse` と打ちます。行の番号を押すか、行をクリックすると変えられます。0 で戻るか閉じます。一覧の下のプレビューが、いまのレベルでどう見えるかを示します。22 言語から選べます。

フォームが出ない画面（ターミナルのセッションをデスクトップアプリやスマホから開いたとき）では、同じことを文字でできます。そこで `/immerse` と打つと、設定をクリックで選べる質問が順に出ます。`/immerse list` で設定を文字で表示し、`/immerse 3` でその行の選択肢を、`/immerse 3 2` でその選択肢を選びます。

## インストール

Claude Code のターミナルで:

```
/plugin install cc-immerse --marketplace kohey127/cc-immerse
```

シェルから:

```sh
claude plugin install cc-immerse --marketplace kohey127/cc-immerse
```

Claude Code が必要です。ターミナル、デスクトップアプリの Code タブ、VS Code 拡張、スマートフォンのアプリのどれでも動きます。何も設定しなければ、母語は日本語、学習中の言語は英語です。どちらも `/immerse` で変えられます。

## 更新

自動更新を一度だけ有効にしてください。`/plugin` の Marketplaces で、`cc-immerse` の auto-update をオンにします。以後、新しいバージョンは Claude Code の起動時に入ります。

手動で更新する場合:

```sh
claude plugin marketplace update cc-immerse
claude plugin update cc-immerse
```

更新後は Claude Code を再起動してください。

---

<details>
<summary>コマンド</summary>

| コマンド | 動作 |
| --- | --- |
| `/immerse` | 入力欄の上に設定を表示する |
| `/immerse off` | レベルを Off にし、入力中の補助も切る |
| `/immerse on` | 切る前の設定に戻す |
| `/immerse open` | 直近の返信の全ブロックで訳を開く |
| `/immerse close` | 開いている訳をすべて閉じる |

</details>

<details>
<summary>費用と制限</summary>

**費用**

翻訳と添削は、あなたの Claude Code アカウントで Claude Haiku を使います。

- レベル 1 と 4 では、返信が先に読む言語で書かれているかぎり、ブロックを開くまで費用はかかりません。レベル 2 と 3、および返信がもう一方の言語のときは、ブロックごとに小さな呼び出しが 1 回かかります。
- 入力中の補助がオンのときは、打つ手を止めるたびに小さな呼び出しが 1 回かかります。

**制限**

- **読み上げ(`/immerse` でオンにしたときだけ)** は、送ったメッセージの下に出る学習中の言語の行を読み上げます。[edge-tts](https://github.com/rany2/edge-tts)(`pip install edge-tts`)を使い、その行は Microsoft の音声合成サービスに送られます。edge-tts が無いときは、その言語の OS の音声で読みます。macOS のみです。
- **試したのはターミナルとデスクトップアプリの Code タブです。** VS Code 拡張とスマートフォンのアプリにも同じ画面を出しますが、まだ試していません。読み上げの音は、セッションが動いているコンピューターで鳴ります。
- **同じ文字を使う言語の組み合わせでは、返信の言語を文字で見分けられません。** その場合、返信は「そのレベルで Claude と話している言語」で書かれているものとして扱います。
- **同じ文字を使う言語の組み合わせでは、待ちが 1 回増えます。** 日本語と英語は文字ですぐに見分けられます。スペイン語と英語は見分けられないので、送信前に小さなモデルへ、どちらの言語かを尋ねます。
- **第三の言語で書いたメッセージには何もしません。** 打ったまま送られ、翻訳も添削も出ません。
- **メッセージに添えて、どの言語で答えるかを Claude に伝えます。** レベル 3 と 4 では学んでいる言語です。これが無いと、Claude は添えられた元の言葉の言語で答えます。レベル 1 と 2 では、母語で打ったときに母語です。これが無いと、学んでいる言語で続いてきたセッションでは、その言語のまま答え続けます。プラグインが Claude に伝えるのはこれだけです。
- **ポインタを乗せる・クリックする操作には、マウスに対応したターミナルが必要です。** 対応していない場合は `/immerse open` を使います。
- **段落はプラグインが描きます。** Claude Code の描画ではないので、太字・斜体・インラインコードの見た目が少し違うことがあり。段落内のリンクは、Claude Code の描画と同じようにクリックできます。
- Claude Code のインターフェース拡張用プラグイン API の上に作られています。この API は早期アクセスで、リリースごとに変わる可能性があります。

</details>

<details>
<summary>現状</summary>

初期段階です。日本語と英語の組み合わせで毎日使われています。ほかの言語はテストで確認していますが、日常での使用はまだです。上の画像は、決められた返信を使って、実際の Claude Code の画面から録画したものです(`screen/record.ts`)。

Claude Code の mod を集めたコミュニティのカタログに掲載されています。mod が何に触れるか、検査に通るかをスキャンした結果です:

[![reach](https://raw.githubusercontent.com/karanb192/awesome-claude-code-mods/main/badges/kohey127--cc-immerse--cc-immerse-reach.svg)](https://mods.aidojo.si/mods/kohey127--cc-immerse--cc-immerse/)

</details>

<details>
<summary>開発と先行プラグイン</summary>

プラグイン本体は `plugin/` にあります。構成、チェック、作業の進め方は `CLAUDE.md` に書いてあります。

```sh
claude plugin validate plugin
claude plugin test plugin
cd screen && bun install && bun test   # 実画面でのチェック
```

[cc-trans](https://github.com/ktk1012/cc-trans) と [Lingo](https://github.com/royisme/lingo) は Claude Code の会話を翻訳するプラグインで、これらを試したことがこのプラグインのきっかけです。どちらも、英語の横に自分の言語を並べます。cc-immerse は英語を前に出し、自分の言語は求めたときだけ見せます。まず英語を読むためです。入力中のプレビューは cc-trans のやり方にならっています。

</details>

役に立ったら、スターを付けてもらえると、ほかの人が見つけやすくなります。

MIT
