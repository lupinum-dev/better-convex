<script setup lang="ts">
const { status, request } = useAgentConsent({ scopes: { 'notes:read': 'Read your notes.' } })
</script>

<template>
  <main>{{ status }} {{ request }}</main>
</template>
