trigger demo_p_ScanLineTrigger on demo_p_Scan_Line__c (before insert, before update, before delete, after insert) {
    if (!demo_p_Config.triggersOn()) return;
    demo_p_ScanLineHandler.run();
}
