# Security rules tests

firebase/firestore.rules against the Firebase emulators with throwaway accounts (scripts/rules-test.ts): **22/22** behave as expected.

| Case | Expected | Result |
|---|---|---|
| an unverified email account cannot write its own machine | deny | pass |
| a verified account writes its own machine | allow | pass |
| a verified account reads its own machine | allow | pass |
| another account cannot read it | deny | pass |
| another account cannot list it | deny | pass |
| another account cannot write into it | deny | pass |
| that other account still writes its own machine | allow | pass |
| a signed-out visitor cannot read it | deny | pass |
| an unknown field is refused | deny | pass |
| a 41-character name is refused | deny | pass |
| a time stamp a day ahead is refused | deny | pass |
| a valid check is stored | allow | pass |
| a check with an unknown status is refused | deny | pass |
| a check with its neural score is stored | allow | pass |
| a valid model is stored | allow | pass |
| a model whose memory does not match its count is refused | deny | pass |
| a model with its neural memory is stored | allow | pass |
| a neural memory with an unknown field is refused | deny | pass |
| a profile with a supported language is stored | allow | pass |
| a profile with another language is refused | deny | pass |
| nothing outside users/ can be written | deny | pass |
| an account deletes its own machine | allow | pass |
