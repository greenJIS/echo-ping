# Echo Ping — Game Design Document

## Vision
A **turn-based tactical sonar stealth** game set in a pitch-black labyrinth. Sound reveals safety and alerts hunters at the exact same moment.

## Closest Comps & Differentiation
- **Closest Comps:** *Dark Echo* (RAC7), *Hitman GO*, *Invisible, Inc.*
- **Why Players Switch:** *Dark Echo* uses real-time steering (awkward drag on mobile touchscreens). **Echo Ping** flips the genre into **turn-based tactics** with **"Turn-Based Sound Tactics."**

## Signature Hook — "Turn-Based Sound Tactics"
1. **Strict 1:1 Turn Pacing:** One player action (step, ping, or throw) advances every hunter by one deterministic tick.
2. **Chalk Memory:** Sonar waves light up walls brightly, then fade into **faint chalk outlines** so you can plan tactics—until a hunter walks near and erases your memory.
3. **Acoustic Floor Surfaces:**
   - **Moss:** Silent movement (zero footstep echo).
   - **Stone:** Standard small step ripple (`1.5` tile radius).
   - **Metal / Glass:** Amplifies noise (`2×` radius) — deadly shortcut near hunters.
4. **Throw Chime Decoy:** Toss a chime onto a revealed tile; it bounces once off walls and rings loudly to pull patrolling hunters away from exits.

## Core Loop
1. Start in darkness with an initial soft spawn pulse.
2. Step quietly across moss/stone or fire a wide Sonar Ping when orientation drops.
3. Track hunter patrol paths and crimson footstep ripples; stay outside alert hearing radius.
4. Toss a Chime decoy to lure hunters off chokepoints, then slip through the green Exit (`E`).

## Non-Goals (MVP)
- No real-time continuous movement or analog virtual joysticks.
- No combat weapons; stealth evasion and acoustic manipulation only.
- No giant open-world floors; tight `11×9` to `15×11` tactical sectors.
