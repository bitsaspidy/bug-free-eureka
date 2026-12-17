---
"@bug-free-eureka/core": minor
"@bug-free-eureka/cli": minor
---

Add rule BFE-008 (insecure session-cookie properties): checks declared express-session, cookie-session and res.cookie options (Secure, HttpOnly, SameSite, lifetime, default name, secret source). The CLI accepts a `BFE-008` entry in the config.
