import { useEffect, useState } from "react";
import { CircleParking, Loader2, Plus, Square } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import {
  api,
  formatDate,
  formatDuration,
  formatMoney,
  formatTime,
  isRunning,
  type Quote,
  type Ticket,
} from "@/lib/api";
import { CardNumberField, DurationPicker, PlateBadge, cardDigits } from "./shared";

/** The current time, ticking once a second. */
export function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function countdown(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function ActiveTickets({ tickets, onChange }: { tickets: Ticket[]; onChange: () => void }) {
  const now = useNow();
  const running = tickets.filter((t) => isRunning(t, now));

  if (running.length === 0) {
    return (
      <Card className="border-dashed">
        <CardContent className="flex flex-col items-center gap-2 py-8 text-center">
          <CircleParking className="size-8 text-muted-foreground" />
          <p className="font-medium">No car parked right now</p>
          <p className="text-sm text-muted-foreground">Pay for parking below and your ticket shows up here.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {running.map((t) => (
        <ActiveTicket key={t.id} ticket={t} now={now} onChange={onChange} />
      ))}
    </div>
  );
}

function ActiveTicket({ ticket, now, onChange }: { ticket: Ticket; now: number; onChange: () => void }) {
  const left = ticket.ends_at - now;
  const length = ticket.ends_at - ticket.starts_at;
  const used = Math.min(100, Math.max(0, ((now - ticket.starts_at) / length) * 100));
  const lowTime = left < 15 * 60_000;

  return (
    <Card className={cn("gap-0 overflow-hidden pt-0", lowTime && "border-warning")}>
      <div className="h-1.5 bg-muted">
        <div
          className={cn("h-full transition-[width] duration-1000", lowTime ? "bg-warning" : "bg-success")}
          style={{ width: `${100 - used}%` }}
        />
      </div>
      <CardContent className="space-y-4 pt-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <PlateBadge plate={ticket.plate} />
              <Badge className="bg-success text-success-foreground">Paid</Badge>
            </div>
            <p className="text-sm font-medium">{ticket.car_park_name}</p>
            <p className="text-xs text-muted-foreground">
              Zone {ticket.zone_code} · started {formatTime(ticket.starts_at)} · paid {formatMoney(ticket.total_paid_cents)}
            </p>
          </div>
          <div className="text-right">
            <p className={cn("font-mono text-3xl font-semibold tabular-nums", lowTime && "text-destructive")}>
              {countdown(left)}
            </p>
            <p className="text-xs text-muted-foreground">left · ends {formatTime(ticket.ends_at)}</p>
          </div>
        </div>
        {lowTime && (
          <p className="rounded-md bg-warning/20 px-3 py-2 text-sm">Your time is nearly up. Add time to avoid a fine.</p>
        )}
        <div className="flex gap-2">
          <ExtendDialog ticket={ticket} onDone={onChange} />
          <EndButton ticket={ticket} onDone={onChange} />
        </div>
      </CardContent>
    </Card>
  );
}

function ExtendDialog({ ticket, onDone }: { ticket: Ticket; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState(30);
  const [card, setCard] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // What is left of the car park's maximum stay.
  const usedMinutes = Math.ceil((ticket.ends_at - ticket.starts_at) / 60_000);
  const roomMinutes = ticket.max_hours * 60 - usedMinutes;

  useEffect(() => {
    if (!open || roomMinutes < 15) return;
    let cancelled = false;
    api
      .quote({ car_park_id: ticket.car_park, minutes })
      .then((q) => !cancelled && setQuote(q))
      .catch(() => !cancelled && setQuote(null));
    return () => {
      cancelled = true;
    };
  }, [open, minutes, ticket.car_park, roomMinutes]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.extend({ session_id: ticket.id, minutes, card_number: cardDigits(card) });
      toast.success(`Added ${formatDuration(minutes)} for ${formatMoney(res.amount_cents)}. Now ends ${formatTime(res.session.ends_at)}.`);
      setOpen(false);
      setCard("");
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => (setOpen(o), setError(null))}>
      <DialogTrigger asChild>
        <Button className="flex-1" disabled={roomMinutes < 15}>
          <Plus />
          {roomMinutes < 15 ? "Max stay reached" : "Add time"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Add time</DialogTitle>
            <DialogDescription>
              {ticket.plate} at {ticket.car_park_name}. You can add up to {formatDuration(roomMinutes)} more.
            </DialogDescription>
          </DialogHeader>
          <DurationPicker maxMinutes={roomMinutes} value={minutes} onChange={setMinutes} />
          <CardNumberField id={`card-${ticket.id}`} value={card} onChange={setCard} />
          {error && (
            <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={busy || !quote}>
              {busy && <Loader2 className="animate-spin" />}
              {quote ? `Pay ${formatMoney(quote.amount_cents)}` : "Pay"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EndButton({ ticket, onDone }: { ticket: Ticket; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  async function end() {
    setBusy(true);
    try {
      await api.end({ session_id: ticket.id });
      toast.success(`Ticket for ${ticket.plate} ended. Safe travels.`);
      onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Square />}
          I've left
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>End this ticket now?</AlertDialogTitle>
          <AlertDialogDescription>
            {ticket.plate} will no longer be covered at {ticket.car_park_name}. Unused time isn't refunded.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep parking</AlertDialogCancel>
          <AlertDialogAction onClick={end}>End ticket</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function TicketHistory({ tickets }: { tickets: Ticket[] }) {
  const now = useNow();
  const past = tickets.filter((t) => !isRunning(t, now));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Past tickets</CardTitle>
      </CardHeader>
      <CardContent>
        {past.length === 0 ? (
          <p className="text-sm text-muted-foreground">Finished tickets will be listed here.</p>
        ) : (
          <ul>
            {past.map((t, i) => (
              <li key={t.id}>
                {i > 0 && <Separator className="my-3" />}
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <PlateBadge plate={t.plate} className="text-xs" />
                      <span className="truncate text-sm font-medium">{t.car_park_name}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(t.starts_at)}, {formatTime(t.starts_at)} – {formatTime(t.ends_at)} (
                      {formatDuration(Math.round((t.ends_at - t.starts_at) / 60_000))})
                    </p>
                  </div>
                  <span className="text-sm font-medium tabular-nums">{formatMoney(t.total_paid_cents)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
