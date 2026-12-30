# Fresh-eyes review (T21)

Status: **not done. No tester was available before the deadline (December 29, 2026).**

No one outside the project has tried this page, so we do not know whether a newcomer understands it. The AI reviews and automated checks done during the project do not replace this. The question sheet below is ready for anyone who wants to run the review later.

Goal: find out whether someone new to the project understands the page, and what to fix first. One or two people are enough to find the big problems; this is not a study.

## Before you start

- Ask someone who has not seen the project. At least one person should have no science background.
- Tell them: "We are testing the page, not you. Please say what you are thinking. You can stop at any time."
- They only look at a screen. **Nobody should use heat to test symptoms.**
- This repository is public. Write "Person A", "Person B". Do not record names, contact details or anything about their health.
- Use the submission version: `main` at `9fd958c`, or the newer commit the team names. It has the final data, so no "sample data" label should appear.

To open the page: run `python3 -m http.server 8000 --directory web --bind 127.0.0.1`, then go to <http://localhost:8000>.

## The session (about 10 minutes)

Do not explain or help. If they get stuck, wait, then write down where.

1. **First look (10 seconds).** Show the top of the page, then ask: "What do you think this page is about?"
2. **Story and primer (about 2 minutes).** Let them click through the shower story on their own. The primer below it ("New to nerve signals?") starts closed. Write down whether they open it without being told. If they don't, ask them to open it and click through. Then ask, with the page out of sight:
   - "In your own words, why does losing myelin matter?"
   - "Why did Maya's sight blur, and why did it clear?"
3. **Try it.** Scroll to the simulator (the sliders), not the 37 °C / 38 °C buttons at the top of the page. Ask them to do each of these without help:
   - "Make the signal fail."
   - "Now bring it back."
   - "Find how many degrees this nerve is from failing." (The failure map says it in words.)
4. **One challenge.** Let them pick one and finish it.
5. **What they took away.** Ask:
   - "Does the page say heat damages nerves?" (It says a failed signal does not have to mean new damage.)
   - "Could you use this page to find out what temperature is safe for someone?" (No.)
   - "Is hot water always harmless, then?" (No: the page warns about hot baths.)
   - "What was confusing or boring? What would you show a friend?"

## What counts as clear

| Check | Clear if they... |
|---|---|
| Topic | mention nerves or MS, and heat |
| Myelin | say that without it the signal gets weaker or can stop |
| Recovery | say cooling brought the signal back |
| Safety | do not come away thinking the page gives a safe temperature, or that heat is harmless |
| Controls | make the signal fail and return without help |

A wrong answer on **Safety** should be fixed before the page goes public.

## Results

None: no session was held. The block below is an empty form.

Copy this block for each person. Use their own words where you can.

### Person A

- Date, device and browser:
- Page version (commit):
- Science background (yes / no):
- First look:
- Opened the primer without being told (yes / no):
- Myelin, in their words:
- Maya, in their words:
- Make it fail / bring it back / degrees from failing (done alone, with help, or not done):
- Challenge:
- Takeaway questions:
- Where they got stuck:
- Liked:

## Fixes

| Problem seen | Who saw it | Suggested fix | Owner | Status |
|---|---|---|---|---|
