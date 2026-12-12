import { useState } from "react";
import { ErrorNote } from "../suite";
import { GroupPicker, People, useCounts, type Group } from "./groups";

/** Real customer groups, built from orders. Pick one to see the people and reach them by phone or WhatsApp. */
export default function Audience() {
  const counts = useCounts();
  const [group, setGroup] = useState<Group>("all");
  return (
    <div className="mh-split">
      <section className="mh-card">
        <header><div><h2>Customer groups</h2><small>Built from real orders. The same phone number counts as one customer.</small></div></header>
        <ErrorNote text={counts.error} />
        <GroupPicker value={group} onChange={setGroup} counts={counts.data} />
      </section>
      <section className="mh-card">
        <header><div><h2>People in this group</h2><small>Tap the phone to call or the chat icon to open WhatsApp.</small></div></header>
        <People group={group} />
      </section>
    </div>
  );
}
