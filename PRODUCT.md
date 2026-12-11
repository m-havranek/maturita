# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
A maturant preparing for the written maturita exam on 9. 3. 2027 (slovenčina + angličtina B2), plus classmates the link gets shared with. Classmates must understand the app without anyone explaining it.

## Product Purpose
Practice for the external written part of the maturita: theory on one screen, exercises built from real NÚCEM/NIVaM tests (2010–2026), flashcards, a mistakes diary, and a full timed test. Success = knowing which topics are weak and fixing them before the exam.

## Positioning
Built on the actual past maturita tests and the author's own notes, with every task showing which year's test it came from and how often a topic appears.

## Operating Context
Used equally on phone (short sessions: flashcards, quick exercises) and on PC (longer blocks: theory, full tests). Installable PWA on GitHub Pages, works offline. Progress lives in the browser's localStorage with manual backup/restore to a JSON file.

## Capabilities and Constraints
- Two subjects (ANJ, SJL) switched in the header; views: Mapa učiva, Učenie (Teória / Cvičenia / Kartičky), Denník chýb, Celý test.
- Single static `index.html` (CSS + JS inline), data in `data/*.json`, service worker `sw.js`. No build step, no framework.
- Keyboard shortcuts in exercises; exam countdown; weak-topic practice; test results chart.
- UI language: Slovak.

## Brand Commitments
- Name "Maturita".
- Light and dark mode following the system setting must stay.

## Evidence on Hand
Real past-test tasks with year references in `data/`. No testimonials or usage numbers; do not invent any.

## Product Principles
- Show what the exam actually asks, sourced to real tests.
- Make the weak spots obvious and one tap away from practice.
- Work in a 5-minute phone session as well as a 2-hour desk session.
- Self-explanatory for a classmate opening the link for the first time.
