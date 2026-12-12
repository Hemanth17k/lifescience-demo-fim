import { LightningElement,api,wire } from 'lwc';
import { getRecord } from "lightning/uiRecordApi";
import VisitType_Field from '@salesforce/schema/Visit.VisitTypeName__c';
import SurgeryName_Field from '@salesforce/schema/Visit.Surgery_Name__c';
import SurgeryStatus_Field from '@salesforce/schema/Visit.Surgical_Status__c';
import scheduleSurgery_Field from '@salesforce/schema/Visit.Is_Scheduled_Surgery__c';
import myTerritory_Field from '@salesforce/schema/Visit.Is_In_My_Territory__c';
import myTer_Field from '@salesforce/schema/Visit.My_Territory__c';
import CCStatusCheck_Field from '@salesforce/schema/Visit.Is_CC_Status_Matched__c';
import Additional_Details_Field from '@salesforce/schema/Visit.Additional_Details__c';
import Location_Account__Field from '@salesforce/schema/Visit.Location_Account__c';
import Is_Created_thru_Schedule_Procedure__Field from '@salesforce/schema/Visit.Is_Created_thru_Schedule_Procedure__c';
import Created_Through_Schedule_Procedure__Field from '@salesforce/schema/Visit.Created_Through_Schedule_Procedure__c';
import Is_My_Cycle_Count__Field from '@salesforce/schema/Visit.Is_My_Cycle_Count__c';
import Cycle_Count_Name__Field from '@salesforce/schema/Visit.Cycle_Count_Name__c';
import Status_On_Surgery_Field from '@salesforce/schema/Visit.Status_on_Surgery__c';
import Procedure_Status2_Field from '@salesforce/schema/Visit.Procedure_Status2__c';
//import Surgeon_Territory_Field from '@salesforce/schema/Visit.Surgeon_Territory__c';
export default class ViewVisit extends LightningElement {
    @api recordId;
    @api objectApiName;

  get fields() {
    //return [VisitType_Field, SurgeryName_Field, Additional_Details_Field, Location_Account__Field,Procedure_Status2_Field, Cycle_Count_Name__Field, Created_Through_Schedule_Procedure__Field, scheduleSurgery_Field, myTerritory_Field, Status_On_Surgery_Field, myTer_Field, CCStatusCheck_Field, Is_Created_thru_Schedule_Procedure__Field, Is_My_Cycle_Count__Field, SurgeryStatus_Field, Surgeon_Territory_Field];
    return [VisitType_Field, SurgeryName_Field, Additional_Details_Field, Location_Account__Field,Procedure_Status2_Field, Cycle_Count_Name__Field, Created_Through_Schedule_Procedure__Field, scheduleSurgery_Field, myTerritory_Field, Status_On_Surgery_Field, myTer_Field, CCStatusCheck_Field, Is_Created_thru_Schedule_Procedure__Field, Is_My_Cycle_Count__Field, SurgeryStatus_Field];
  }

  @wire(getRecord, { recordId: "$recordId", fields: "$fields" })
  record;

  get name() {
    return this.record?.data?.fields?.Name?.value ?? "";
  }
}