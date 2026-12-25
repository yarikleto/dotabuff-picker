# Voice

Picks go by faster than anyone can click. With voice on, hold `Space`, say what
happened, let go, and the board fills in as if you had clicked it.

It runs on your computer only. The [published site](website.md#no-voice-here)
has no server to run the models on, so its **Talk** button is disabled.

## Setup

```bash
npm install
brew install llama.cpp
npm run voice             # http://localhost:5190
```

The first start downloads two models into `~/.cache/dotabuff-picker`, about
5.4 GB, and continues where it stopped if interrupted. The language model needs
about 6 GB of free memory. The browser asks for the microphone once.

## Talking

Hold `Space`, or press and hold **Talk** beside the hero search, and speak.
Nothing on the board changes while you hold. When you let go, the whole speech
is read at once, so you can correct yourself on the way:

> They banned Earthshaker, oh wait, I was wrong, they picked him.

is one enemy pick. The strip at the bottom shows what was heard and what was
done, and **Undo** takes the whole speech back.

| Say | What happens |
| --- | --- |
| "They picked Axe and Lion, we have CM" | Picks for each side |
| "Pudge is mid", "Axe is probably offlane" | Their position; without one it is guessed, as on a click |
| "We banned Io, they banned Tusk" | Bans with a side |
| "Bans are Lina, Techies and Zeus" | Bans with no side |
| "Not Tiny, Tinker", "remove Pudge" | Fixes the board |
| "I'm playing offlane" | Your own seat: the pick list keeps to it, and teammates are not put there |
| "Swap sides", "undo", "new game" | The same as the buttons |
| "Show me a mid who is best against them" | [An answer in the grid](ui.md#asking-for-a-hero) |
| "Who should I ban?", "who do we ban against their mid?" | The ban list opens with the heroes to take away from them |

A question can name a position, heroes or seats to be good against, heroes or
seats to be good beside, and a blink, stun, silence, invisibility or heal: "a
support with a stun who is good with our carry and against Pudge".

A question never picks or bans anybody. A question about bans is read from the
enemy's side: "against their mid" lists the heroes who play best beside that
mid, "good against our carry" the ones who would beat your carry. If they have
no mid yet, the strip says so and shows nothing.

When a speech makes no sense, or a hero in it was not really said, the picker
says it did not understand and leaves that part off the board.

`Space` works while the browser window has focus. It types a space in text
fields, except in the empty search box. One speech can last 110 seconds.

## How it works

1. The page records 16 kHz mono sound and sends it when you let go.
2. [GigaAM v4](https://huggingface.co/istupakov/gigaam-v4-onnx) turns it into
   letters through ONNX Runtime. `scripts/voice-ears.mjs` picks the words,
   leaning towards hero names and the words of a draft.
3. `scripts/voice-prompt.mjs` replaces the names it is sure of with hero ids.
4. Gemma 4 E4B under llama.cpp turns the rest into commands such as
   `pick enemy axe 3`, `show 2 vs 1 has blink` or `showban any with 2`. A grammar holds it to real
   heroes and real actions. Sides and positions that were said plainly are then
   checked against its answer, and a hero nobody named is thrown out.
5. The page plays the commands through the same reducer a click goes through.
   Questions are answered by the picker's own numbers, not by the model.

A short speech takes about half a second after you let go on an Apple silicon
laptop, a long one about two. Nothing leaves the computer: the server listens
on localhost and refuses requests from other sites.

## Another language model

`--brain` hands step 4 to Claude Code or Codex through
[harness-bridge](https://github.com/yarikleto/harness-bridge), with the
subscription it is signed in to. The words then go to that service, and an
answer takes two to six seconds.

```bash
npm run voice -- --brain=claude
npm run voice -- --brain=codex --model=MODEL
```

`HBRIDGE_BIN` names the binary if `hbridge` is not on the path. `--model` with
the local brain is a path to another GGUF file. `--port` moves the server.

## Another spoken language

`scripts/voice-language.mjs` holds everything that depends on English: how
heroes are called, the rules and the examples. A file of the same shape saved
as `scripts/voice-language.local.mjs` adds a language next to it, and a switch
appears beside **Talk**. The speech model has to understand that language too.
