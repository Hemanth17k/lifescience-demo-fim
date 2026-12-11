trigger fa_ProductItem_Trigger on ProductItem (before insert, after insert, after update) {
    // demo_p FIM demo guard: skip batches made only of demo_p records (see Docs/demo_p_Build/00_Overview.md §3.1)
    if (demo_p_OtherDemoGuard.allOurs(Trigger.new)) return;

    
    if(Trigger.IsInsert && Trigger.IsBefore && System.Label.Execute_Product_Item_Update_Owner_Trigger == 'TRUE'){
        fa_ProductItem_Trigger_Handler.updateOwner(Trigger.New);
    }
    if(Trigger.IsInsert && Trigger.IsAfter && System.Label.Execute_Product_Item_Update_Owner_Trigger == 'TRUE'){
        fa_ProductItem_Trigger_Handler.shareProductItems(Trigger.NewMap.KeySet());
    }
    if(Trigger.IsUpdate && Trigger.IsAfter && System.Label.Execute_Product_Item_Update_Owner_Trigger == 'TRUE'){
        fa_ProductItem_Trigger_Handler.shareProductItems(Trigger.NewMap.KeySet());
    }
}