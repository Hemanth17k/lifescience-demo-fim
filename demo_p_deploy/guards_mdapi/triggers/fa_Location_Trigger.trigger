trigger fa_Location_Trigger on Location (after insert, after update) {
    // demo_p FIM demo guard: skip batches made only of demo_p records (see Docs/demo_p_Build/00_Overview.md §3.1)
    if (demo_p_OtherDemoGuard.allOurs(Trigger.new)) return;

    
    if(Trigger.IsUpdate && Trigger.IsAfter && System.Label.Execute_Location_Trigger == 'TRUE'){        
        fa_Location_Trigger_Handler.updateOwnerFieldValues(Trigger.NewMap, Trigger.OldMap);
    }    
    if(Trigger.isInsert && Trigger.isAfter && System.Label.Execute_Location_Trigger == 'TRUE'){
        fa_Location_Trigger_Handler.shareLocations(Trigger.NewMap.KeySet());
    }
}