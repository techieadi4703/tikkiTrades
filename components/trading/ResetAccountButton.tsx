'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { resetTradingAccount } from '@/lib/actions/trading.actions';

export default function ResetAccountButton({ startingCash }: { startingCash: string }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const reset = () => startTransition(async () => {
    try {
      await resetTradingAccount();
      toast.success(`Account reset to ${startingCash}`);
      setOpen(false);
    } catch {
      toast.error('Could not reset the account. Please try again.');
    }
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="border-white/10 bg-white/5 text-gray-300 hover:bg-white/10">Reset account</Button>
      </DialogTrigger>
      <DialogContent className="bg-[#050505] border-[#222222] text-gray-100 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reset paper account?</DialogTitle>
          <DialogDescription className="text-gray-400">This closes every position and returns your cash to {startingCash}. Your order history is kept.</DialogDescription>
        </DialogHeader>
        <Button onClick={reset} disabled={pending} className="bg-red-500 hover:bg-red-600 text-white">{pending ? 'Resetting...' : 'Close positions and reset'}</Button>
      </DialogContent>
    </Dialog>
  );
}
