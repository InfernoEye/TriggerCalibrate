import { ButtonItem, DialogButton, Field, Focusable, PanelSection, PanelSectionRow, staticClasses } from "@decky/ui";
import { callable, definePlugin } from "@decky/api";
import { useEffect, useRef, useState } from "react";
import { FaGamepad } from "react-icons/fa";

type Trigger = { key: string; label: string; device: string; value: number; min: number; max: number; saved: boolean };
type Result = { ok: boolean; msg: string };
const list = callable<[], Trigger[]>("list_triggers");
const sample = callable<[string, number], { high: number; median: number }>("sample");
const apply = callable<[string, number, number], Result>("apply");
const reset = callable<[string], string>("reset");
const reload = callable<[], Result>("reload_input");
const report = callable<[string], string>("make_report");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const BLUE = "#5cc8ff", ORANGE = "#ffb347", GREEN = "#7ee081", RED = "#ff8a80";
type Phase = { step: number; color: string; head: string; text: string };
const IDLE: Phase = { step: 0, color: BLUE, head: "Test your triggers", text: "Squeeze each one. Calibrate only if it can't reach 0% and 100%." };

const percent = (t: Trigger) => Math.round(Math.min(1, Math.max(0, (t.value - t.min) / (t.max - t.min || 1))) * 100);
const Bar = ({ value, color, height }: { value: number; color: string; height: number }) => (
  <div style={{ height, borderRadius: height / 2, background: "#4a5160" }}>
    <div style={{ width: `${value}%`, height, borderRadius: height / 2, background: color }} />
  </div>
);

const small = { minWidth: 0, width: "100%", padding: "10px 4px", fontSize: 13 };

function Content() {
  const [triggers, setTriggers] = useState<Trigger[]>([]);
  const [phase, setPhase] = useState<Phase>(IDLE);
  const [active, setActive] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const job = useRef(0);
  const reported = useRef(false);

  const saveReport = async (reason: string) => {
    try { setNote(`Report saved: ${await report(reason)}. Read it before sharing.`); }
    catch (e) { setNote(`Couldn't save the report: ${e}`); }
  };
  const fail = (head: string, text: string) => setPhase({ step: 0, color: RED, head, text });

  useEffect(() => {
    let live = true;
    (async () => {
      let empty = 0;
      while (live) {
        try {
          const t = await list();
          if (!live) break;
          setTriggers(t);
          empty = t.length ? 0 : empty + 1;
          if (empty === 10 && !reported.current) { reported.current = true; saveReport("no triggers detected"); }
        } catch (e) {
          if (!reported.current) { reported.current = true; fail("Scan failed", `${e}`); saveReport(`scan failed: ${e}`); }
        }
        await wait(300);
      }
    })();
    return () => { live = false; job.current++; };
  }, []);

  const calibrate = async (t: Trigger) => {
    const id = ++job.current;
    const stale = () => id !== job.current;
    const count = async (step: number, color: string, head: string, text: string) => {
      for (let s = 3; s > 0 && !stale(); s--) {
        setPhase({ step, color, head, text: `${text} Measuring in ${s}…` });
        await wait(1000);
      }
      if (stale()) return null;
      setPhase({ step, color, head, text: "Measuring…" });
      return sample(t.key, 2);
    };
    setActive(t.key); setNote("");
    try {
      const rest = await count(1, BLUE, "Let go", `Don't touch the ${t.label.toLowerCase()}.`);
      if (!rest || stale()) return;
      const full = await count(2, ORANGE, "Pull and hold", `Squeeze the ${t.label.toLowerCase()} all the way and keep holding.`);
      if (!full || stale()) return;
      const r = await apply(t.key, rest.high, full.median);
      if (r.ok) setPhase({ step: 3, color: GREEN, head: "Now apply it", text: `${r.msg} Restart input below. Controls drop for a few seconds.` });
      else {
        fail("Try again", r.msg);
        saveReport(`rejected ${t.key} rest=${rest.high} full=${full.median}`);
      }
    } catch (e) {
      if (!stale()) { fail("Something broke", `${e}`); saveReport(`calibration error: ${e}`); }
    } finally {
      if (!stale()) setActive("");
    }
  };

  const run = async (work: () => Promise<Phase>) => {
    setBusy(true);
    try { setPhase(await work()); }
    catch (e) { fail("Something broke", `${e}`); saveReport(`action failed: ${e}`); }
    setBusy(false);
  };
  const restart = () => run(async () => {
    const r = await reload();
    if (!r.ok) saveReport(r.msg);
    return { step: r.ok ? 3 : 0, color: r.ok ? GREEN : RED, head: r.ok ? "Restart Steam" : "Restart failed", text: r.msg };
  });
  const restore = (t: Trigger) => run(async () => ({ ...IDLE, step: 3, color: GREEN, head: "Now apply it", text: `${await reset(t.key)}. Restart input below.` }));
  const cancel = () => { job.current++; setActive(""); setPhase(IDLE); };

  const head = !triggers.length && phase === IDLE
    ? { ...IDLE, color: RED, head: "No triggers yet", text: "Connect a controller. If yours is connected, save a report." }
    : phase;
  const shown = active ? triggers.filter((t) => t.key === active) : triggers;
  const many = new Set(triggers.map((t) => t.device)).size > 1;

  return (
    <PanelSection>
      <PanelSectionRow>
        <div style={{ display: "flex", gap: 4, marginBottom: 10 }}>
          {[0, 1, 2].map((i) => <div key={i} style={{ flex: 1, height: 4, background: i < head.step ? head.color : "#4a5160" }} />)}
        </div>
        <div style={{ border: `2px solid ${head.color}`, borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 24, fontWeight: 700, color: head.color, marginBottom: 6 }}>{head.head}</div>
          <div style={{ fontSize: 14, lineHeight: 1.4 }}>{head.text}</div>
        </div>
      </PanelSectionRow>
      {Array.from(new Set(shown.map((t) => t.device + t.key.slice(0, 9)))).map((id) => {
        const pair = shown.filter((t) => t.device + t.key.slice(0, 9) === id)
          .sort((x, y) => x.label.localeCompare(y.label));
        return (
          <PanelSectionRow key={id}>
            {many && <div style={{ fontSize: 12, marginTop: 8 }}>{pair[0].device}</div>}
            <Focusable flow-children="row" style={{ display: "flex", gap: 8, marginTop: 12 }}>
              {pair.map((t) => (
                <Focusable key={t.key} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ textAlign: "center", fontSize: 13 }}>{t.label.split(" ")[0]} {percent(t)}%</div>
                  <Bar value={percent(t)} color={head.color} height={8} />
                  {!active && <DialogButton style={small} disabled={busy} onClick={() => calibrate(t)}>Calibrate {t.label.split(" ")[0].toLowerCase()}</DialogButton>}
                  {!active && t.saved && <DialogButton style={small} disabled={busy} onClick={() => restore(t)}>Reset to original</DialogButton>}
                </Focusable>
              ))}
            </Focusable>
          </PanelSectionRow>
        );
      })}
      <div style={{ height: 28 }} />
      <PanelSectionRow>
        {active
          ? <ButtonItem layout="below" onClick={cancel}>Cancel</ButtonItem>
          : <>
              <ButtonItem layout="below" disabled={busy} onClick={restart}>Restart InputPlumber</ButtonItem>
              <ButtonItem layout="below" disabled={busy} onClick={() => saveReport("requested by user")}>Save compatibility report</ButtonItem>
            </>}
      </PanelSectionRow>
      {note && <PanelSectionRow><Field focusable description={note} /></PanelSectionRow>}
    </PanelSection>
  );
}

export default definePlugin(() => ({
  name: "Trigger Calibrate",
  titleView: <div className={staticClasses.Title}>Trigger Calibrate</div>,
  content: <Content />,
  icon: <FaGamepad />,
}));
