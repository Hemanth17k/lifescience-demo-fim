/**
 * demo_p lightweight FIM demo, Stage 6: audit locking.
 * Reps may only move an audit New -> In Progress -> Submitted, and only add / change / delete scan rows while it is open.
 * Tally rows and later statuses belong to the office (demo_p_Recon) and to our own services (bypass).
 */
public without sharing class demo_p_AuditLock {
    public static final Set<String> OPEN = new Set<String>{ 'New', 'In Progress' };
    public static final String MSG = 'This audit is submitted. Ask the office to change it.';
    @TestVisible static Boolean bypass = false;

    public static Boolean exempt() {
        return bypass || FeatureManagement.checkPermission('demo_p_Recon') || FeatureManagement.checkPermission('demo_p_Back_Office');
    }

    public static void withBypass(List<SObject> recs, Boolean isInsert) {
        if (recs == null || recs.isEmpty()) return;
        Boolean was = bypass;
        bypass = true;
        try {
            if (isInsert) insert recs; else update recs;
        } finally {
            bypass = was;
        }
    }
    public static void withBypass(List<SObject> recs) { withBypass(recs, false); }
    public static void deleteWithBypass(List<SObject> recs) {
        if (recs == null || recs.isEmpty()) return;
        Boolean was = bypass;
        bypass = true;
        try { delete recs; } finally { bypass = was; }
    }

    /** Allowed rep moves: New -> In Progress, New/In Progress -> Submitted. Other field edits only while open. */
    public static void checkVisits(List<Visit> audits, Map<Id, Visit> olds) {
        if (exempt()) return;
        for (Visit v : audits) {
            Visit o = olds.get(v.Id);
            String fromStatus = o.demo_p_Audit_Status__c, to = v.demo_p_Audit_Status__c;
            if (!OPEN.contains(fromStatus)) { v.addError(MSG); continue; }
            if (fromStatus == to) continue;
            Boolean ok = (fromStatus == 'New' && to == 'In Progress') || to == 'Submitted';
            if (!ok) v.demo_p_Audit_Status__c.addError('You can only start or submit an audit.');
        }
    }
}
