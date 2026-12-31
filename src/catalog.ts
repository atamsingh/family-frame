/** What people can add with one press. Anything else is added with its link. */
export interface Ready {
  kind: "module" | "theme" | "seasons";
  /** The id in its module.json or theme.json. A frame has one collection of seasons, so those have none. */
  id: string;
  name: string;
  about: string;
  link: string;
}

export const READY: Ready[] = [
  { kind: "module", id: "clock", name: "Clock", about: "The time and date, in five ways", link: "atamsingh/family-frame-module-clock" },
  { kind: "module", id: "calendar", name: "Calendar", about: "Everyone's plans, from Google, Apple, Outlook and others", link: "atamsingh/family-frame-module-calendar" },
  { kind: "module", id: "chores", name: "Chores", about: "Who does what today, and whose turn it is", link: "atamsingh/family-frame-module-chores" },
  { kind: "module", id: "groceries", name: "Groceries", about: "A shopping list that sorts itself", link: "atamsingh/family-frame-module-groceries" },
  { kind: "module", id: "notes", name: "Notes", about: "Short notes for the whole family", link: "atamsingh/family-frame-module-notes" },
  { kind: "module", id: "weather", name: "Weather", about: "Now, the coming hours and the days ahead", link: "atamsingh/family-frame-module-weather" },
  { kind: "module", id: "briefing", name: "Briefing", about: "A sentence or two about today, written by AI", link: "atamsingh/family-frame-module-briefing" },
  { kind: "module", id: "inbox", name: "Inbox", about: "Send it a photo or text, and AI puts it where it belongs", link: "atamsingh/family-frame-module-inbox" },
  { kind: "module", id: "cameras", name: "Cameras", about: "Your cameras at home, live. Needs a computer that's always on", link: "atamsingh/family-frame-module-cameras" },
  { kind: "module", id: "learn", name: "Learn", about: "First words for small children, with videos", link: "atamsingh/family-frame-module-learn" },
  { kind: "module", id: "screensaver", name: "Screensaver", about: "An aquarium, a sleepy sky, and numbers on a bed", link: "atamsingh/family-frame-module-screensaver" },
  { kind: "seasons", id: "", name: "Seasons and holidays", about: "Dresses up the wall for the time of year, by itself", link: "atamsingh/family-frame-seasons" },
  { kind: "theme", id: "christmas", name: "Christmas", about: "Gift tags by day, tree lights and snow in the evening", link: "atamsingh/family-frame-theme-christmas" },
];
