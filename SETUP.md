# Connect Facebook and Instagram

You need a Facebook Page you manage, and an Instagram business or creator account linked to that Page. Personal profiles can't be published to.

Meta changes its dashboard often, so some labels may differ from what's written here.

## 1. Create your Meta app (once)

1. Go to https://developers.facebook.com/apps/ and log in. Register as a developer if it asks.
2. Create an app, with any name and your email.
3. For use cases, choose **Manage everything on your Page** and **Manage messaging & content on Instagram**. Don't choose **Authenticate and request data from users with Facebook Login**: it can't be combined with the Page one, and use cases can't be removed later.
4. For the business step, choose your business portfolio, or skip it for now.
5. Add the permissions. Open **Use cases** in the left menu, then:
   - **Customize** the Page use case and click **Add** next to `pages_manage_posts`, `pages_read_engagement` and `pages_show_list`.
   - **Customize** the Instagram use case, choose **API setup with Facebook login**, and click **Add all required permissions** for content. Check under **Permissions and features** that `instagram_basic` and `instagram_content_publish` are there. Don't choose the setup with Instagram login: an app can only have one, and splitqueue needs the Facebook one.
6. If the Facebook Login settings let you list redirect addresses, add `http://localhost:4747/auth/meta/callback`. Apps in development mode normally accept localhost without this.

You don't need App Review to publish to your own Page and Instagram account. It's for apps used by other people.

## 2. Connect

1. In splitqueue, click **Log in to Facebook** or **Log in to Instagram** at the top. Either one connects both.
2. Paste the **App ID** and **App Secret** from **App settings > Basic**. Treat the secret like a password.
3. Click **Save and log in**, log in to Facebook in the private window that opens, and allow every permission. Select both your Page and your Instagram account. Then close that window. splitqueue shows your accounts within a few seconds.

### More than one workspace

Every workspace logs in separately, through the same Meta app. You only enter the App ID and Secret once.

- **The same Facebook account, another Page:** log in from the other workspace, then choose its Page with the Facebook button at the top. When Facebook asks which Pages to allow, select the Pages of all your workspaces, because leaving one out may disconnect it.
- **A different Facebook account:**
  1. In your Meta app's dashboard, open **App roles** and add that account, for example as a tester or developer. Without a role, Meta won't let it give the publishing permissions unless the app passes App Review.
  2. Log in to Facebook with that account and accept the invitation. It may be under https://developers.facebook.com/requests.
  3. In splitqueue, open the workspace, click **Log in to Facebook**, and log in with that account.

Every login opens in a private window of your default browser, so Facebook asks who you are each time, and your normal windows stay logged in as they were. Private windows share their logins with each other, so close any others that are logged in to Facebook first.

## 3. Make posts visible to everyone

While your app is in **development mode**, Meta shows what it publishes only to people with a role on the app. To let everyone see your posts, switch the app to **Live** (or **Publish** it) in the dashboard. Meta may ask for a privacy policy address first.

Connect splitqueue before switching, because Meta may refuse the localhost address for a live app. If you need to connect again later, switch back to development mode while you do it.

**Try one unimportant post first** and check it while logged out of Facebook.

## If something goes wrong

- **No Page found:** click **Finish Facebook setup** at the top, then **log in with business access**, and check that you selected the Page during login.
- **No Instagram account:** link it to your Page in the Page's settings, then log out and log in.
- **Invalid Scopes:** the permissions it names aren't added to your app yet. Do step 1.5, then log in again.
- **Login expired:** Meta logins can end after about 60 days or a password change. Click your account at the top, then **Log out**, and log in.
