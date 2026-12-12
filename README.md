# cc-immerse

[![release](https://img.shields.io/github/v/release/kohey127/cc-immerse)](https://github.com/kohey127/cc-immerse/releases/latest)
[![license](https://img.shields.io/github/license/kohey127/cc-immerse)](LICENSE)
[![validates](https://raw.githubusercontent.com/karanb192/awesome-claude-code-mods/main/badges/kohey127--cc-immerse--cc-immerse-validates.svg)](https://mods.aidojo.si/mods/kohey127--cc-immerse--cc-immerse/)

English | [日本語](README.ja.md) | [简体中文](README.zh-CN.md)

**Learn a language while you work with Claude Code.**

The pictures show an English speaker learning Spanish. Any two of 22 languages can be set.

![Ask in English, read the answer in Spanish, click for the English](assets/en-es/hero.gif)

Ask in your language. Read the answer in the one you are learning. Click when you are stuck.

## Type in either language

![English gets its Spanish, Spanish gets its correction](assets/en-es/typing.gif)

Type in your language and see it in Spanish. Type in Spanish and see it corrected. Nothing to switch.

## Go at your own pace

**Level 1.** You and Claude talk in your language. Spanish is one click away.

![Level 1](assets/en-es/level-1.png)

**Level 2.** The same, with the Spanish beside it.

![Level 2](assets/en-es/level-2.png)

**Level 3.** You and Claude talk in Spanish. Your language is beside it.

![Level 3](assets/en-es/level-3.png)

**Level 4.** Spanish. Your language is one click away.

![Level 4](assets/en-es/level-4.png)

## Nothing you mean is lost

A translation can miss what you meant. So Claude never gets a translation alone.

| Level | What Claude gets |
| --- | --- |
| 1, 2 | Exactly what you typed |
| 3, 4 | The Spanish version as your message, with your own words beside it |

```
¿Cuál es el estado de la compilación?   ← your message, in Spanish
<original-message language="English">
What is the build status?               ← what you typed, kept beside it
</original-message>
```

Where the two differ, Claude goes by your own words: with a translation made wrong on purpose, it followed the original in 3 of 3 tries (measured with Japanese and English). What you type in Spanish is sent as typed; the correction is shown to you, not to Claude.

## One screen of settings

![/immerse: a row a setting, each with its number, and a preview of the level in force](assets/en-es/settings.gif)

Type `/immerse`. Press a row's number, or click it, to change it; 0 goes back or closes. The preview under the list shows what your level gives you. 22 languages.

The same by words, for a screen that does not show the form (a terminal session opened from the desktop app or the phone): `/immerse` there asks the settings as questions to click through, and `/immerse list` shows them as text, `/immerse 3` a row's choices, and `/immerse 3 2` picks one.

## Install

In a Claude Code terminal session:

```
/plugin install cc-immerse --marketplace kohey127/cc-immerse
```

From a shell:

```sh
claude plugin install cc-immerse --marketplace kohey127/cc-immerse
```

Claude Code is needed: in a terminal, in the desktop app's Code tab, in the VS Code extension or in the phone app. Then type `/immerse` and pick your two languages: with nothing set, your language is Japanese and the one you are learning is English.

## Updating

Turn on automatic updates once: in `/plugin`, under Marketplaces, switch on auto-update for `cc-immerse`. New versions then arrive when Claude Code starts.

To update by hand:

```sh
claude plugin marketplace update cc-immerse
claude plugin update cc-immerse
```

Restart Claude Code afterwards.

---

<details>
<summary>Commands</summary>

| Command | What it does |
| --- | --- |
| `/immerse` | Shows the settings above the prompt |
| `/immerse off` | Sets the level to Off and help while typing off |
| `/immerse on` | Brings back what was set |
| `/immerse open` | Opens the translation for every block of the latest reply |
| `/immerse close` | Closes every open translation |

</details>

<details>
<summary>Cost and limits</summary>

**What it costs**

Translations and corrections run on Claude Haiku through your own Claude Code account.

- At levels 1 and 4 a reply costs nothing until you open a block, when it is in the language you read first. At levels 2 and 3, and for a reply in the other language, each block is one small call.
- With help while typing on, a draft costs one small call each time you pause.

**Limits**

- **Read aloud (off unless switched on in `/immerse`)** speaks the line in the language you are learning under each message you send. It uses [edge-tts](https://github.com/rany2/edge-tts) (`pip install edge-tts`), which sends that line to Microsoft's speech service; without it, a system voice of that language reads it. macOS only.
- **Tried in a terminal and in the Code tab of the desktop app.** The VS Code extension and the phone app get the same screens, but have not been tried yet. Read aloud plays on the computer the session runs on.
- **In a pair that shares an alphabet, a reply's language cannot be told by its letters.** It is taken to be in the language you and Claude talk in at your level.
- **Pairs that share an alphabet cost one more wait.** Japanese and English are told apart by their letters, at once. Spanish and English are not, so the small model is asked which language a message is in before it is sent.
- **A message in a third language is left alone**: sent as typed, with no translation and no correction.
- **Claude is told, beside your message, which language to answer in.** At levels 3 and 4 that is the language you are learning: without it Claude answers in the language of your own words, which it can see. At levels 1 and 2 it is your own language, when you type in it: without it a session that has been in the learned language goes on in that one. This is all the plugin says to Claude.
- **Pointing and clicking need a terminal that reports the mouse.** Without it, use `/immerse open`.
- **Paragraphs are drawn by the plugin**, not by Claude Code, so bold, italics and inline code may look slightly different; their links can be clicked, as Claude Code's can.
- Built on Claude Code's plugin API for interface mods, which is early access and may change between releases.

</details>

<details>
<summary>Status</summary>

Early. It has been used daily for Japanese and English. The other languages, Spanish included, are covered by tests, not yet by daily use. The pictures above are recorded from a real Claude Code screen with scripted replies (`screen/record.ts`).

Listed in the community catalogue of Claude Code mods, which scans what a mod can access and whether it validates:

[![reach](https://raw.githubusercontent.com/karanb192/awesome-claude-code-mods/main/badges/kohey127--cc-immerse--cc-immerse-reach.svg)](https://mods.aidojo.si/mods/kohey127--cc-immerse--cc-immerse/)

</details>

<details>
<summary>Development and prior work</summary>

The plugin is in `plugin/`. `CLAUDE.md` describes the layout, the checks and how the work is done.

```sh
claude plugin validate plugin
claude plugin test plugin
cd screen && bun install && bun test   # checks on a real screen
```

[cc-trans](https://github.com/ktk1012/cc-trans) and [Lingo](https://github.com/royisme/lingo) translate Claude Code conversations, and trying them led to this plugin. They show your own language next to the English. cc-immerse keeps the English in front and shows your language only when you ask, so that you read the English first. The live preview while you type follows the approach cc-trans takes.

</details>

If this is useful to you, a star helps other people find it.

MIT
