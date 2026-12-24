# SOP RS-ALERT-01: issuing a public road alert

*Draft standard operating procedure for a RoadSetu pilot. It is to be adopted, changed or replaced by the road authority (NHAI, state PWD or highway police) before any real use. RoadSetu builds it into the approval screen and the audit log.*

## Why it exists

An officer should not have to choose between a missed pile-up and the blame for a false alarm. This SOP sets out what "reasonable care" means before a public alert. An officer who follows it, and whose checklist is on record, has acted correctly even if the alert turns out to be a false alarm.

The cost of the two mistakes is not equal. A false alarm slows traffic on a few kilometres for up to 20 minutes, and one click withdraws it. A missed alert in fog can mean a multi-vehicle crash.

## Who may approve

The control-room officer on duty, signed in with the staff code. Nothing public goes out without a person. The rules and the AI only **propose** an alert.

## Before approving: the checklist (shown on screen)

| # | Check | Required | Where the officer sees it |
|---|---|---|---|
| 1 | **Two independent sources agree**, and the latest is under 10 minutes old. Sources can be a toll booth, a patrol, CCTV, a roadside post, or two drivers who have actually driven that stretch. | Yes | The proposal's "Evidence" line, and the block strip with its trust and age pills |
| 2 | **A patrol, CCTV or the toll booth was asked to verify**, where one is available | Recommended | Radio or phone. On a rural road with none, check 1 is enough |
| 3 | **The alert is advisory**, it **expires by itself** after 20 minutes, and it **will be withdrawn** when the road is clear | Yes | The alert text and the CAP `<expires>` field |

The officer may add an **officer ID**. It is written into the audit log with the approval.

The approve button stays disabled until checks 1 and 3 are ticked, and the server refuses a public-alert approval that arrives without them.

## What the record shows

Each approval adds one line to the audit log, for example:

> APPROVED by the control room: … (under SOP RS-ALERT-01 by PCR-14; confirmed: two independent sources agree, the latest under 10 min old; the alert is advisory, expires by itself, and will be withdrawn when the road is clear)

The record also keeps the evidence behind the proposal, the CAP 1.2 message as sent, each revision, the extension questions, and the withdrawal. Together they show what the officer knew and when.

## After approving

1. **Watch the block strip.** If the road clears, withdraw the alert with one click. Drivers and the feed are told, and the CAP message is cancelled.
2. **Before 20 minutes are up**, RoadSetu asks whether to extend the alert if the road is still red. Approve the extension, or let it expire.
3. **If the alert was a false alarm**, withdraw it. A mistaken source does not count against an officer who followed the checklist. And by rule, a single low-trust source (one phone, or one roadside post) can never turn a block red on its own.

## What it does not replace

This SOP does not replace the authority's legal procedures for road closure, the 112 emergency response, or police instructions on the ground. RoadSetu's alerts are advisory, like a variable message sign.
