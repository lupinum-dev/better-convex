<template>
  <div class="container">
    <h1>Guard Protected</h1>
    <p>If you can see this while logged out, route protection failed.</p>
    <button class="btn" data-testid="sign-out-and-go-home" @click="signOutAndGoHome">
      Sign out and go to the start page
    </button>
  </div>
</template>

<script setup lang="ts">
definePageMeta({
  layout: 'sidebar',
  convexAuth: true,
})

const { client } = useConvexAuth()

async function signOutAndGoHome() {
  await client.signOut()
  await navigateTo('/')
}
</script>
