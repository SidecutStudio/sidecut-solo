# Shape domain

## What it does

Settles what things are called, which states they can be in, where their rules live, how routes are named and how folders are laid out, before code spreads a second name or a pile of flags. For a messy codebase, it proposes the structure and the order of moves, and changes nothing until you pick.

## When to reach for it

- "what should we call this, a job or an application?"
- "add interview reminders, where should that code go?"
- "this codebase has gotten messy, how should it be structured? show me before you move anything"
- Not for renaming one variable (solo-build does that).

## It's working if

- `docs/domain.md` gains a glossary entry as soon as a term is settled.
- A state is one list of values, never a new `is...` flag.
- A restructure arrives as a proposal with each moved rule's new home, and no file moves until you say so.
