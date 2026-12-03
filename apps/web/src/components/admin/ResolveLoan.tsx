import { resolveLoanAction } from '@/app/actions/admin';
import { AForm } from '@/components/admin/AForm';

/**
 * Finance resolves a "Needs bank check" loan after confirming with Azania Bank (staff guide §4):
 * booked → loan ID and CBS reference from the bank; not booked → what the bank said. Never a retry.
 */
export function ResolveLoan({ id, number }: { id: string; number: string }) {
  return (
    <div className="ad-row" style={{ gap: 18, flexWrap: 'wrap', alignItems: 'flex-start' }}>
      <AForm action={resolveLoanAction.bind(null, id)} submit="Booked by Azania" label={`Record loan for ${number} as booked`} inline>
        <input type="hidden" name="outcome" value="COMPLETED" />
        <input className="ad-input" name="loanId" placeholder="Loan ID" aria-label="Loan ID" required style={{ width: 130 }} />
        <input className="ad-input" name="cbsReference" placeholder="CBS reference" aria-label="CBS reference" required style={{ width: 150 }} />
        <input className="ad-input" name="loanInterest" placeholder="Interest (opt.)" aria-label="Interest" style={{ width: 120 }} />
        <input className="ad-input" name="outstandingAmount" placeholder="Total to repay (opt.)" aria-label="Outstanding amount" style={{ width: 150 }} />
      </AForm>
      <AForm action={resolveLoanAction.bind(null, id)} submit="Not booked" submitClass="ad-btn line" label={`Record loan for ${number} as not booked`} inline>
        <input type="hidden" name="outcome" value="FAILED" />
        <input className="ad-input" name="reason" placeholder="What the bank said" aria-label="Reason" required style={{ width: 180 }} />
      </AForm>
    </div>
  );
}
