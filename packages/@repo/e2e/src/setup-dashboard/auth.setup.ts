import path from 'node:path'
import {fileURLToPath} from 'node:url'

import {test as setup} from '@playwright/test'

import {authenticateUser} from '../helpers/authenticateUser'
import {withRateLimitBypass} from '../helpers/rateLimitBypass'

const __filename = fileURLToPath(import.meta.url)
const AUTH_FILE = path.join(path.dirname(__filename), '..', '..', '.auth', 'dashboard.json')

setup('authenticate in the Dashboard', async ({browser, baseURL}) => {
  const context = await browser.newContext()

  try {
    await authenticateUser(context, {origin: baseURL!, expectedRedirectUrl: baseURL!})

    const loginUrl = new URL('https://api.sanity.work/v1/auth/login/sanity')
    loginUrl.searchParams.set('origin', baseURL!)
    loginUrl.searchParams.set('type', 'token')

    const page = await context.newPage()
    await page.goto(loginUrl.toString())
    const token = await page.waitForFunction(() => localStorage.getItem('__sanity_auth_token'))
    const {token: authToken} = JSON.parse((await token.jsonValue())!) as {token: string}

    const tour = await context.request.post(
      'https://api.sanity.work/vX/journey/tours/dashboard-tour-1743177931463',
      {headers: withRateLimitBypass({Authorization: `Bearer ${authToken}`})},
    )

    if (!tour.ok()) {
      throw new Error(`Marking the Dashboard tour seen failed (${tour.status()})`)
    }

    await context.storageState({path: AUTH_FILE})
  } finally {
    await context.close()
  }
})
