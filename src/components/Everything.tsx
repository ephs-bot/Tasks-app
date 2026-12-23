"use client";

import { useState } from "react";
import type { Everything as Data } from "@/app/api/everything/route";
import { dayIn, groupItems, sayDay, sayPast, workPlace, type Filter, type Item } from "@/lib/items";

const FILTERS: Filter[] = ["All", "Inbox", "Tasks", "Reading"];

export function Everything({ data, onOpen, onRead }: { data: Data; onOpen: (item: Item) => void; onRead: (items: Item[]) => void }) {
  const [filter, setFilter] = useState<Filter>("All");
  const [find, setFind] = useState("");
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const today = dayIn(timeZone);
  const groups = groupItems(data.items, filter, find, today);
  const emails = data.items.filter((i) => i.kind === "email").length;

  const age = (item: Item) => {
    if (item.due) return `For ${sayDay(item.due, today)}`;
    const day = sayPast(dayIn(timeZone, new Date(item.date)), today);
    if (item.kind === "email") return `Arrived ${day}`;
    return workPlace(item) ? `In ${workPlace(item)}` : `Last touched ${day}`;
  };

  return (
    <main>
      <div className="page">
        <h1>Everything</h1>
        <div className="filters">
          {FILTERS.map((name) => (
            <button key={name} aria-pressed={name === filter} onClick={() => setFilter(name)}>
              {name}
            </button>
          ))}
          <label htmlFor="find" className="sr">
            Find
          </label>
          <input id="find" placeholder="Find an email or task" value={find} onChange={(e) => setFind(e.target.value)} />
        </div>
        {groups.map((group) => (
          <section key={group.name} className="group">
            <h2>{group.name}</h2>
            {["Inbox", "To read"].includes(group.name) && group.items.length > 1 && (
              <button className="small mine" onClick={() => onRead(group.items)}>
                Read these on one page
              </button>
            )}
            {group.items.map((item) => (
              <button key={item.ref} className="row" onClick={() => onOpen(item)}>
                <span>{item.title}</span>
                <span className="where small soft">{item.kind === "email" ? item.where : "Google Tasks"}</span>
                <span className="small soft">{age(item)}</span>
              </button>
            ))}
            {group.name === "Inbox" && !find && data.inboxTotal > emails && (
              <p className="small soft">
                {emails} of {data.inboxTotal} have been read so far. Come back in a minute for the rest, or{" "}
                <a href="https://mail.google.com/mail/#inbox" target="_blank" rel="noreferrer">
                  open Gmail
                </a>
                .
              </p>
            )}
          </section>
        ))}
        {!groups.length && <p className="group">{find ? "Nothing by that name. Try fewer letters." : "Nothing here. Enjoy it."}</p>}
      </div>
    </main>
  );
}
