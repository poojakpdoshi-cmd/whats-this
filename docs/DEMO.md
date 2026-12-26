# One-minute demo

**Set up:** run `npm run demo` in one terminal and open the page it prints. Keep a second terminal ready. If you ran it before, run `npm run demo:reset` first.

| Time | Do | Say |
| --- | --- | --- |
| 0:00 | Show the Chai stall. Total: Rs 30. | "I built this shop with AI. I can't read the code. My fear is always the same: I ask for one thing, and something else quietly breaks." |
| 0:08 | Press **WhatsThis**, then **Remember how it works now**. | "So first, WhatsThis tries every button. Even Place order and Delete all orders, in a hidden copy where nothing is really sent. Look: still 1 order." |
| 0:18 | In the terminal: `npm run demo:edit`. | "Now the AI adds a 10% discount for big orders. I use the same edit every time, so the demo is fair." |
| 0:25 | The button turns yellow. Press **See what broke**. | "It noticed the edit. I press one button." |
| 0:33 | Point at **Place order**: *It now sends total = null instead of 30.* | "The page is one thing. This is worse: every order would now be saved with no total. It found that without sending one." |
| 0:42 | Press **Copy a small fix prompt**. | "My AI gets the edit and only the lines that matter, and it tells me how many tokens that takes." |
| 0:50 | Press **Undo the last edit**. Wait for *All 4 parts still work the same*. | "Or I take the edit back. It checks again and proves it. No git, no reading code." |

**Before the edit:** Place order sends `total = 30`. **After it:** `total = null`, and the page says "Total: Rs NaN". The AI renamed `qty` to `quantity` in one file and nowhere else.

If a judge asks "is that edit staged?": yes, `demo/ai-edit.mjs` makes it, so the demo is the same every time. Break check knows nothing about it, and you can change any file in `demo/src` by hand instead.

## If you have another minute

| Do | Say |
| --- | --- |
| Run `npm run demo:edit` again, press **WhatsThis**, then **What did the last edit change?** | "It reads the edit for me: the AI now says quantity where the other files still say qty. That is the bug, before I even ran a check." |
| Press **What if the server fails?** | "It acts out a broken server, a slow one, an empty answer and a logged-out one. Place order copes. Delete all orders can be pressed twice." |
| Alt + click the heading, **Change the words or the look**, type a new name, **Save it in my code**, then **Undo**. | "I can fix a word myself, in the real code, and take it back." |
| Pick **हिन्दी** at the bottom of the panel, then Alt + click **Place order**. | "And it explains my app in my language." |

Run `npm run demo:reset` when you're done.
