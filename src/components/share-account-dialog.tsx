import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Trash2 } from "lucide-react";
import {
  shareAccountByEmail,
  listAccountShares,
  revokeShare,
} from "@/lib/share.functions";

export function ShareAccountDialog({
  accountId,
  accountName,
  open,
  onOpenChange,
}: {
  accountId: string;
  accountName: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const list = useServerFn(listAccountShares);
  const share = useServerFn(shareAccountByEmail);
  const revoke = useServerFn(revokeShare);

  const [email, setEmail] = useState("");
  const [permission, setPermission] = useState<"view" | "edit">("view");

  const { data: shares = [] } = useQuery({
    queryKey: ["account-shares", accountId],
    queryFn: () => list({ data: { account_id: accountId } }),
    enabled: open,
  });

  const addM = useMutation({
    mutationFn: () => share({ data: { account_id: accountId, email, permission } }),
    onSuccess: (r) => {
      toast.success(`Shared with ${r.email}`);
      setEmail("");
      qc.invalidateQueries({ queryKey: ["account-shares", accountId] });
    },
    onError: (e: any) => toast.error(e?.message ?? "Could not share"),
  });

  const revokeM = useMutation({
    mutationFn: (share_id: string) => revoke({ data: { share_id } }),
    onSuccess: () => {
      toast.success("Access revoked");
      qc.invalidateQueries({ queryKey: ["account-shares", accountId] });
    },
    onError: (e: any) => toast.error(e?.message ?? "Could not revoke"),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-serif">Share {accountName}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => { e.preventDefault(); if (email) addM.mutate(); }}
        >
          <div className="grid grid-cols-[1fr_140px] gap-2">
            <div className="space-y-2">
              <Label>Email</Label>
              <Input
                type="email"
                required
                placeholder="person@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Access</Label>
              <Select value={permission} onValueChange={(v) => setPermission(v as "view" | "edit")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="view">View only</SelectItem>
                  <SelectItem value="edit">Can edit</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={addM.isPending}>
              {addM.isPending ? "Sharing…" : "Share"}
            </Button>
          </DialogFooter>
        </form>

        <div className="space-y-2 border-t border-border pt-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Shared with</p>
          {shares.length === 0 ? (
            <p className="text-sm text-muted-foreground">Not shared with anyone yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {shares.map((s) => (
                <li key={s.id} className="flex items-center justify-between py-2 text-sm">
                  <div>
                    <div className="font-medium">{s.email}</div>
                    <div className="text-xs text-muted-foreground capitalize">{s.permission} access</div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => revokeM.mutate(s.id)}
                    disabled={revokeM.isPending}
                  >
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
