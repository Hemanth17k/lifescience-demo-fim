trigger demo_p_EssCoOwnerTrigger on demo_p_ESS_Co_Owner__c (before insert, before delete, after insert, after delete) {
    if (!demo_p_Config.triggersOn()) return;
    demo_p_EssSharingService.run();
}
