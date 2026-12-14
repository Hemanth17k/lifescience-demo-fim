/**
 * demo_p lightweight FIM demo, Stage 4 (2026-12-13): the ESS Order, made right after the create request instead of inside it.
 * Saving an Order runs three managed packages' Order triggers (SBQQ, blng, vlocity_ins) and another demo's process, and the
 * platform sometimes stalls 7–30 s at the start of that save; our own code is about 0.3 s. So demo_p_VisitTrigger (after insert,
 * behind the kill switch as before) only enqueues this job, and the New ESS form answers once the Visit and co-owners are saved.
 *  - Runs as the user who created the ESS (the rep), like the trigger did, and calls demo_p_EssService.ensureOrders:
 *    idempotent (locks the Visits, links an Order that already exists), shares the Order with co-owners added before it
 *    existed, writes a failure to the SAP panel.
 *  - The kill switch is checked once, when the Visit is inserted (the trigger), exactly as the synchronous Order was;
 *    a job already queued still runs. The hub's Try again checks the switch again.
 *  - The hub shows "Preparing the ESS…" until the Order is there, and Try again after a failure.
 * Never throws.
 */
public without sharing class demo_p_EssOrderJob implements Queueable {
    @TestVisible static Set<Id> enqueued = new Set<Id>(); // per transaction: one job per Visit
    @TestVisible static Boolean noSlotForTest = false;

    final Set<Id> visitIds;
    public demo_p_EssOrderJob(Set<Id> visitIds) { this.visitIds = new Set<Id>(visitIds); }

    /**
     * Queues one job for the Visits not queued yet in this transaction. Without a free queueable slot (e.g. the Visits are
     * inserted inside another async job), the Orders are made now, the old synchronous way, so no ESS is left without both.
     */
    public static void enqueue(Set<Id> ids) {
        Set<Id> todo = new Set<Id>(ids);
        todo.removeAll(enqueued);
        if (todo.isEmpty()) return;
        enqueued.addAll(todo);
        Boolean queued = false;
        try {
            // checked first: the LimitException itself can't be caught
            if (!noSlotForTest && Limits.getQueueableJobs() < Limits.getLimitQueueableJobs()) queued = System.enqueueJob(new demo_p_EssOrderJob(todo)) != null;
        } catch (Exception e) {
            queued = false; // e.g. the chained-job depth inside another async job
        }
        if (!queued) demo_p_EssService.ensureOrders(todo);
    }

    public void execute(QueueableContext qc) {
        Map<Id, String> problems = demo_p_EssService.ensureOrders(visitIds);
        if (!problems.isEmpty()) System.debug(LoggingLevel.WARN, 'demo_p ESS order job: ' + problems);
    }
}
