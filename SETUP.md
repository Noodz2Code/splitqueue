# Connect Facebook, Instagram and TikTok

The first three sections are for Facebook and Instagram. TikTok has [its own](#tiktok).

You need a Facebook Page you manage, and an Instagram business or creator account linked to that Page. Personal profiles can't be published to.

splitqueue shows the main steps too, when you click **Log in to Facebook** in a workspace without keys. Meta changes its dashboard often, so some labels may differ from what's written here.

## 1. Create your Meta app

1. Go to https://developers.facebook.com/apps/ and log in. Register as a developer if it asks.
2. Create an app, with any name and your email.
3. For use cases, choose **Manage everything on your Page** and **Manage messaging & content on Instagram**. Don't choose **Authenticate and request data from users with Facebook Login**: it can't be combined with the Page one, and use cases can't be removed later.
4. For the business step, choose your business portfolio, or skip it for now.
5. Add the permissions. Open **Use cases** in the left menu, then:
   - **Customize** the Page use case and click **Add** next to `pages_manage_posts`, `pages_read_engagement` and `pages_show_list`.
   - **Customize** the Instagram use case, choose **API setup with Facebook login**, and turn on **Manage content on Instagram** (it may say **Add all required permissions**). Check under **Permissions and features** that `instagram_basic` and `instagram_content_publish` are there. Don't choose the setup with Instagram login: an app can only have one, and splitqueue needs the Facebook one.
6. If the Facebook Login settings let you list redirect addresses, add `http://localhost:4747/auth/meta/callback`. Apps in development mode normally accept localhost without this.

You don't need App Review to publish to your own Page and Instagram account. It's for apps used by other people.

## 2. Connect

1. In splitqueue, click **Log in to Facebook** or **Log in to Instagram** at the top. Either one connects both.
2. Paste the **App ID** and **App Secret** from **App settings > Basic**. Treat the secret like a password.
3. Click **Save and log in**, log in to Facebook in the private window that opens, and allow every permission. Select both your Page and your Instagram account. Then close that window. splitqueue shows your accounts within a few seconds.

### More than one workspace

Every workspace has its own App ID and App Secret, and logs in separately. splitqueue asks for the keys the first time you log in from a workspace, and keeps them in that workspace's file in the `env` folder. To change them later, log out and click **Log in to Facebook**, then **Use a different app** in the message at the top.

- **Another Meta app:** create it with the Facebook account you'll log in with, as in step 1, and enter its keys in the workspace. The other workspaces stay as they are.
- **The same app and Facebook account, another Page:** enter the same keys in the other workspace and log in, then choose its Page with the Facebook button at the top. When Facebook asks which Pages to allow, select the Pages of all your workspaces, because leaving one out may disconnect it.
- **The same app, a different Facebook account:**
  1. In your Meta app's dashboard, open **App roles** and add that account, for example as a tester or developer. Without a role, Meta won't let it give the publishing permissions unless the app passes App Review.
  2. Log in to Facebook with that account and accept the invitation. It may be under https://developers.facebook.com/requests.
  3. In splitqueue, open the workspace, enter the same keys, and log in with that account.

Every login opens in a private window of your default browser, so Facebook asks who you are each time, and your normal windows stay logged in as they were. Private windows share their logins with each other, so close any others that are logged in to Facebook first.

## 3. Make posts visible to everyone

While your app is in **development mode**, Meta shows what it publishes only to people with a role on the app. To let everyone see your posts, switch the app to **Live** (or **Publish** it) in the dashboard. Meta may ask for a privacy policy address first.

Connect splitqueue before switching, because Meta may refuse the localhost address for a live app. If you need to connect again later, switch back to development mode while you do it.

**Try one unimportant post first** and check it while logged out of Facebook.

## If something goes wrong

- **No Page found:** click **Finish Facebook setup** at the top, then **log in with business access**, and check that you selected the Page during login.
- **No Instagram account:** link it to your Page in the Page's settings, then log out and log in.
- **Facebook shows an error in the private window:** click **It shows an error** in splitqueue's message at the top. The most common ones are below.
- **Invalid Scopes:** the permissions it names aren't added to your app yet. Do step 1.5, then log in again.
- **Login expired:** Meta logins can end after about 60 days or a password change. Click your account at the top, then **Log out**, and log in.
- **This app is not currently accessible:** the Facebook account you're logging in with probably has no role on your Meta app. See "The same app, a different Facebook account" above. Or the workspace has the keys of the wrong app: click **Use a different app**. If it's the account that made the app, look for a warning on the app's dashboard.

## TikTok

splitqueue can send **videos** to your TikTok inbox as drafts. You finish them in the TikTok app, where you add the caption and choose who can see it.

What TikTok doesn't allow a personal app to do:

- **Pictures and photo carousels** can't be sent, because TikTok only fetches them from a website you own. Post those in the TikTok app.
- **Posting directly** would only make private posts until TikTok approves the app, and its rules say it doesn't approve tools made for your own accounts.
- **Captions** don't travel with a draft. Use **Copy caption** in splitqueue.

### 1. Create your TikTok app

TikTok changes this site often, so some labels may differ.

1. Go to https://developers.tiktok.com/apps/, log in and connect an app.
2. Create a **sandbox** for it. That lets you use the app without sending it in for review.
3. In the sandbox, add the products **Login Kit** and **Content Posting API**.
4. In Login Kit, choose **Desktop** and add this redirect address: `http://localhost:4747/auth/tiktok/callback`. If you start splitqueue on another port, use that number.
5. Check that the scopes `user.info.basic` and `video.upload` are there.
6. Under the sandbox's **target users**, add the TikTok accounts you'll log in with, up to 10. It can take an hour before they work.

### 2. Connect

1. In splitqueue, open a workspace and click **Log in to TikTok** at the top.
2. Paste the **Client key** and **Client secret** of the sandbox. Treat the secret like a password.
3. Click **Save and log in**, log in to TikTok in the private window that opens, and allow both permissions.

Every workspace has its own keys and login, so it can use a different TikTok app and account. To use one app for several workspaces, enter the same keys in each.

### 3. Send a video

Open a video, switch on TikTok and click **Send to TikTok**. You can also schedule it, and the draft is sent at that time. Then open the notification in your TikTok inbox to finish and post it, and tick **Posted** in splitqueue.

**Try one unimportant video first.** TikTok says a sandbox has limits on public videos, without saying whether that covers drafts you post yourself. Check that you can choose who sees it before you rely on this.

### If something goes wrong

- **An error about the redirect address or client key:** check step 1.4, and that you copied the sandbox's keys, not the other ones.
- **You can't log in at all:** the account isn't one of the sandbox's target users yet.
- **At most 5 unposted drafts a day:** post or delete some in the TikTok app.
- **The video is refused:** it has to be MP4, MOV or WebM, up to 10 minutes, with sides of 360 to 4096 pixels and 23 to 60 frames a second.
