#!/usr/bin/env python3
"""Build and sign the 取件码提取 iOS Shortcut.

Triggered by a Shortcuts personal automation (Message contains 取,
Run Immediately, Run Shortcut with the message as input). The shortcut
extracts pickup codes from the SMS text and adds a reminder to the
「待取件」list in Apple Reminders, with the full SMS in the notes.
Signing goes through RoutineHub HubSign; only the shortcut definition
is sent, never any SMS content.
"""
import os
import plistlib
import uuid
from sign import sign

NAME = "取件码提取"
LIST_NAME = "待取件"
# Three-segment codes (6-5-0261, B1-22-333456) and two-segment codes
# (49-5859), guarded so dates/tracking numbers are not matched.
PATTERN = (
    r"(?<![0-9A-Za-z-])"
    r"(?:[A-Za-z]?\d{1,3}-\d{1,3}-\d{1,6}|\d{2,3}-\d{4,6})"
    r"(?![0-9-])"
)
HERE = os.path.dirname(os.path.abspath(__file__))

text_uuid = str(uuid.uuid4()).upper()
match_uuid = str(uuid.uuid4()).upper()
combine_uuid = str(uuid.uuid4()).upper()
if_group = str(uuid.uuid4()).upper()


def output_ref(output_uuid, output_name):
    return {"Type": "ActionOutput", "OutputUUID": output_uuid,
            "OutputName": output_name}


def attachment(value):
    return {"Value": value, "WFSerializationType": "WFTextTokenAttachment"}


def token_string(template, refs):
    ranges, pos, i = {}, 0, 0
    for ch in template:
        if ch == "￼":
            ranges[f"{{{pos},1}}"] = refs[i]
            i += 1
        pos += len(ch.encode("utf-16-le")) // 2
    return {
        "Value": {"string": template, "attachmentsByRange": ranges},
        "WFSerializationType": "WFTextTokenString",
    }


sms_text = output_ref(text_uuid, "文本")
matches = output_ref(match_uuid, "匹配")
codes = output_ref(combine_uuid, "组合文本")


def add_reminder(title_template, title_refs):
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.addnewreminder",
        "WFWorkflowActionParameters": {
            "WFCalendarItemTitle": token_string(title_template, title_refs),
            "WFCalendarItemCalendar": LIST_NAME,
            "WFCalendarItemNotes": token_string("￼", [sms_text]),
        },
    }


actions = [
    {
        "WFWorkflowActionIdentifier": "is.workflow.actions.comment",
        "WFWorkflowActionParameters": {
            "WFCommentActionText": (
                "配合「信息」自动化使用：收到包含「取」的短信时立即运行，"
                "把短信作为输入传入。本捷径提取取件码并添加到提醒事项"
                "「待取件」列表，短信原文放在备注里。"
            ),
        },
    },
    {
        "WFWorkflowActionIdentifier": "is.workflow.actions.detect.text",
        "WFWorkflowActionParameters": {
            "UUID": text_uuid,
            "WFInput": attachment({"Type": "ExtensionInput"}),
        },
    },
    {
        "WFWorkflowActionIdentifier": "is.workflow.actions.text.match",
        "WFWorkflowActionParameters": {
            "UUID": match_uuid,
            "WFMatchTextPattern": PATTERN,
            "WFMatchTextCaseSensitive": False,
            "text": token_string("￼", [sms_text]),
        },
    },
    {
        "WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
        "WFWorkflowActionParameters": {
            "GroupingIdentifier": if_group,
            "WFControlFlowMode": 0,
            "WFCondition": 100,
            "WFInput": {"Type": "Variable", "Variable": attachment(matches)},
        },
    },
    {
        "WFWorkflowActionIdentifier": "is.workflow.actions.text.combine",
        "WFWorkflowActionParameters": {
            "UUID": combine_uuid,
            "text": attachment(matches),
            "WFTextSeparator": "Spaces",
        },
    },
    add_reminder("📦 取件码 ￼", [codes]),
    {
        "WFWorkflowActionIdentifier": "is.workflow.actions.notification",
        "WFWorkflowActionParameters": {
            "WFNotificationActionTitle": token_string("📦 取件码 ￼", [codes]),
            "WFNotificationActionBody": "已加入提醒事项「待取件」",
            "WFNotificationActionSound": True,
        },
    },
    {
        "WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
        "WFWorkflowActionParameters": {
            "GroupingIdentifier": if_group,
            "WFControlFlowMode": 1,
        },
    },
    add_reminder("📦 取件短信（未识别到码）", []),
    {
        "WFWorkflowActionIdentifier": "is.workflow.actions.notification",
        "WFWorkflowActionParameters": {
            "WFNotificationActionTitle": "📦 收到取件短信",
            "WFNotificationActionBody": "没识别到取件码，原文已加入提醒事项「待取件」",
            "WFNotificationActionSound": True,
        },
    },
    {
        "WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
        "WFWorkflowActionParameters": {
            "GroupingIdentifier": if_group,
            "WFControlFlowMode": 2,
        },
    },
]

INPUT_CLASSES = [
    "WFAppContentItem", "WFAppStoreAppContentItem", "WFArticleContentItem",
    "WFContactContentItem", "WFDateContentItem", "WFEmailAddressContentItem",
    "WFFolderContentItem", "WFGenericFileContentItem", "WFImageContentItem",
    "WFiTunesProductContentItem", "WFLocationContentItem", "WFDCMapsLinkContentItem",
    "WFAVAssetContentItem", "WFPDFContentItem", "WFPhoneNumberContentItem",
    "WFRichTextContentItem", "WFSafariWebPageContentItem", "WFStringContentItem",
    "WFURLContentItem",
]

shortcut = {
    "WFWorkflowClientVersion": "3107.0.8.2",
    "WFWorkflowClientRelease": "22.1",
    "WFWorkflowMinimumClientVersion": 900,
    "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowTypes": [],
    "WFWorkflowIcon": {
        "WFWorkflowIconStartColor": 4292093695,
        "WFWorkflowIconGlyphNumber": 59511,
    },
    "WFWorkflowImportQuestions": [],
    "WFWorkflowInputContentItemClasses": INPUT_CLASSES,
    "WFWorkflowOutputContentItemClasses": [],
    "WFWorkflowHasShortcutInputVariables": True,
    "WFWorkflowActions": actions,
}

if __name__ == "__main__":
    unsigned = os.path.join(HERE, f"{NAME}.shortcut")
    with open(unsigned, "wb") as f:
        plistlib.dump(shortcut, f, fmt=plistlib.FMT_BINARY)
    print(f"unsigned: {unsigned}")

    signed = os.path.join(HERE, f"{NAME}.signed.shortcut")
    data = sign(shortcut, NAME)
    with open(signed, "wb") as f:
        f.write(data)
    print(f"signed:   {signed} ({len(data)}B)")
