---
'@sanity/sdk': minor
---

Add `@sanity/sdk/oauth`, OAuth building blocks for hosts that run their own sign-in, such as Sanity Studio, starting with an OAuth session. The session renews the token pair ahead of expiry and on demand, shares it across tabs under a Web Lock, and ends it on a refused refresh token or a sign-out.
