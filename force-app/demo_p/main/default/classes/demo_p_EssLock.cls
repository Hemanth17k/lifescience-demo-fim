/**
 * demo_p lightweight FIM demo, Stage 4: once an ESS leaves New/Incomplete, reps can't change it or its lines.
 * Exempt: Back Office (custom permission) and our own services (bypass).
 */
public without sharing class demo_p_EssLock {
    public static final String MSG = 'This ESS is submitted. Ask back office to change it.';
    @TestVisible static Boolean bypass = false;

    public static Boolean exempt() {
        return bypass || FeatureManagement.checkPermission('demo_p_Back_Office');
    }

    /** Updates records with the lock (and line rules) switched off. */
    public static void withBypass(List<SObject> recs) {
        if (recs == null || recs.isEmpty()) return;
        Boolean was = bypass;
        bypass = true;
        try { update recs; } finally { bypass = was; }
    }

    public static void checkVisits(List<Visit> visits, Map<Id, Visit> olds) {
        if (exempt()) return;
        for (Visit v : visits) {
            if (!demo_p_EssService.OPEN.contains(olds.get(v.Id).demo_p_ESS_Status__c)) v.addError(MSG);
        }
    }
}
