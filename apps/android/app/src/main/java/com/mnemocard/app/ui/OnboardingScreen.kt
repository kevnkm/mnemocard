package com.mnemocard.app.ui

import android.app.Activity
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.mnemocard.app.Account
import com.mnemocard.app.OnboardingCatalog
import com.mnemocard.app.OnboardingProfile
import com.mnemocard.app.OnboardingStore
import com.mnemocard.app.R

private enum class OnboardingStep { Subjects, Motivation, Goal, Interests, Auth }

/**
 * Multi-step onboarding flow:
 * Subjects -> Motivation -> Daily Goal -> Interests -> Optional Sign In.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun OnboardingScreen(
    initialProfile: OnboardingProfile,
    account: Account?,
    onComplete: (
        subjectIds: List<String>,
        motivation: String,
        dailyGoalMinutes: Int,
        interests: List<String>,
    ) -> Unit,
) {
    val context = LocalContext.current
    val activity = context as? Activity
    val signedIn = account != null && !account.isAnonymous
    val includeAuthStep = remember { OnboardingStore.isFirebaseConfigured && !signedIn }
    val steps = remember(includeAuthStep) {
        if (includeAuthStep) {
            listOf(
                OnboardingStep.Subjects,
                OnboardingStep.Motivation,
                OnboardingStep.Goal,
                OnboardingStep.Interests,
                OnboardingStep.Auth,
            )
        } else {
            listOf(
                OnboardingStep.Subjects,
                OnboardingStep.Motivation,
                OnboardingStep.Goal,
                OnboardingStep.Interests,
            )
        }
    }

    var stepIndex by rememberSaveable { mutableIntStateOf(0) }
    var subjectIds by rememberSaveable { mutableStateOf(initialProfile.subjectIds) }
    var motivation by rememberSaveable { mutableStateOf(initialProfile.motivation) }
    var dailyGoalMinutes by rememberSaveable { mutableIntStateOf(initialProfile.dailyGoalMinutes) }
    var interests by rememberSaveable { mutableStateOf(initialProfile.interests) }
    var authBusy by remember { mutableStateOf(false) }
    var authError by remember { mutableStateOf<String?>(null) }

    val step = steps[stepIndex.coerceIn(0, steps.lastIndex)]
    val isLastStep = stepIndex == steps.lastIndex

    val canContinue = when (step) {
        OnboardingStep.Subjects -> subjectIds.isNotEmpty()
        OnboardingStep.Motivation -> motivation.isNotEmpty()
        OnboardingStep.Goal -> true
        OnboardingStep.Interests -> interests.size >= OnboardingCatalog.REQUIRED_INTERESTS
        OnboardingStep.Auth -> !authBusy
    }

    fun finish() {
        onComplete(subjectIds, motivation, dailyGoalMinutes, interests)
    }

    fun next() {
        if (!canContinue) return
        if (isLastStep) finish() else stepIndex += 1
    }

    fun skipStep() {
        if (isLastStep) finish() else stepIndex += 1
    }

    fun toggle(list: List<String>, item: String): List<String> =
        if (item in list) list - item else list + item

    Scaffold(
        topBar = {
            Column(
                Modifier
                    .fillMaxWidth()
                    .windowInsetsPadding(WindowInsets.statusBars)
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    if (stepIndex > 0) {
                        IconButton(onClick = { stepIndex -= 1 }, enabled = !authBusy) {
                            Icon(painterResource(R.drawable.ic_arrow_back), contentDescription = "Back")
                        }
                    } else {
                        Spacer(Modifier.size(48.dp))
                    }
                    Text(
                        "Step ${stepIndex + 1} of ${steps.size}",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    TextButton(onClick = ::skipStep, enabled = !authBusy) {
                        Text("Skip")
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    steps.indices.forEach { i ->
                        Box(
                            Modifier
                                .weight(1f)
                                .height(4.dp)
                                .clip(CircleShape)
                                .background(
                                    if (i <= stepIndex) MaterialTheme.colorScheme.primary
                                    else MaterialTheme.colorScheme.surfaceVariant,
                                ),
                        )
                    }
                }
            }
        },
        bottomBar = {
            if (step != OnboardingStep.Auth) {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .background(MaterialTheme.colorScheme.surface)
                        .windowInsetsPadding(WindowInsets.navigationBars),
                ) {
                    HorizontalDivider()
                    Button(
                        onClick = ::next,
                        enabled = canContinue,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 20.dp, vertical = 12.dp)
                            .height(48.dp),
                    ) {
                        Text(if (isLastStep) "Start learning" else "Continue")
                    }
                }
            }
        },
    ) { padding ->
        Column(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    when (step) {
                        OnboardingStep.Subjects -> "What do you want to learn?"
                        OnboardingStep.Motivation -> "Why are you learning?"
                        OnboardingStep.Goal -> "Set a daily goal"
                        OnboardingStep.Interests -> "What are you into?"
                        OnboardingStep.Auth -> "Save your progress"
                    },
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    when (step) {
                        OnboardingStep.Subjects -> "Pick a few subjects. We'll tailor your feed and recommendations."
                        OnboardingStep.Motivation -> "This helps us shape your study plan."
                        OnboardingStep.Goal -> "You can change this anytime."
                        OnboardingStep.Interests ->
                            "Pick at least ${OnboardingCatalog.REQUIRED_INTERESTS}. AI mnemonics will use them to make cards stick."
                        OnboardingStep.Auth ->
                            "Sign in with Google to sync your decks and preferences across devices — or skip for now."
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            when (step) {
                OnboardingStep.Subjects -> {
                    Column(verticalArrangement = Arrangement.spacedBy(18.dp)) {
                        OnboardingCatalog.subjectCategories.forEach { category ->
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    "${category.emoji} ${category.label}",
                                    style = MaterialTheme.typography.labelLarge,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                FlowRow(
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    category.subjects.forEach { sub ->
                                        val selected = sub in subjectIds
                                        FilterChip(
                                            selected = selected,
                                            onClick = { subjectIds = toggle(subjectIds, sub) },
                                            label = { Text(OnboardingCatalog.formatSubjectLabel(sub)) },
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                OnboardingStep.Motivation -> {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        OnboardingCatalog.motivations.forEach { option ->
                            OptionCard(
                                emoji = option.emoji,
                                title = option.label,
                                subtitle = null,
                                selected = motivation == option.id,
                                onClick = { motivation = option.id },
                            )
                        }
                    }
                }

                OnboardingStep.Goal -> {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        OnboardingCatalog.dailyGoals.forEach { goal ->
                            OptionCard(
                                emoji = goal.emoji,
                                title = goal.label,
                                subtitle = "${goal.minutes} min / day",
                                selected = dailyGoalMinutes == goal.minutes,
                                onClick = { dailyGoalMinutes = goal.minutes },
                            )
                        }
                    }
                }

                OnboardingStep.Interests -> {
                    Column(verticalArrangement = Arrangement.spacedBy(18.dp)) {
                        Text(
                            "${interests.size} / ${OnboardingCatalog.REQUIRED_INTERESTS} selected",
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        OnboardingCatalog.interestCategories.forEach { category ->
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    "${category.emoji} ${category.label}",
                                    style = MaterialTheme.typography.labelLarge,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                FlowRow(
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    category.items.forEach { item ->
                                        val selected = item in interests
                                        FilterChip(
                                            selected = selected,
                                            onClick = { interests = toggle(interests, item) },
                                            label = { Text(item) },
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                OnboardingStep.Auth -> {
                    Surface(
                        shape = RoundedCornerShape(20.dp),
                        tonalElevation = 2.dp,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(
                            Modifier.padding(24.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(14.dp),
                        ) {
                            Text("☁️", fontSize = 36.sp)
                            Button(
                                onClick = {
                                    if (activity == null) {
                                        finish()
                                        return@Button
                                    }
                                    authBusy = true
                                    authError = null
                                    OnboardingStore.signInWithGoogle(
                                        activity = activity,
                                        onSuccess = {
                                            authBusy = false
                                            finish()
                                        },
                                        onError = { msg ->
                                            authBusy = false
                                            authError = msg
                                        },
                                    )
                                },
                                enabled = !authBusy,
                                modifier = Modifier.fillMaxWidth().height(50.dp),
                            ) {
                                if (authBusy) {
                                    CircularProgressIndicator(
                                        modifier = Modifier.size(18.dp),
                                        strokeWidth = 2.dp,
                                        color = MaterialTheme.colorScheme.onPrimary,
                                    )
                                    Spacer(Modifier.width(10.dp))
                                }
                                Text("Continue with Google")
                            }
                            OutlinedButton(
                                onClick = ::finish,
                                enabled = !authBusy,
                                modifier = Modifier.fillMaxWidth().height(46.dp),
                            ) {
                                Text("Continue without signing in")
                            }
                            if (authError != null) {
                                Text(
                                    authError!!,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.error,
                                    textAlign = TextAlign.Center,
                                )
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(16.dp))
        }
    }
}

@Composable
private fun OptionCard(
    emoji: String,
    title: String,
    subtitle: String?,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val border = if (selected) {
        BorderStroke(1.5.dp, MaterialTheme.colorScheme.primary)
    } else {
        BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
    }
    val container = if (selected) {
        MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.45f)
    } else {
        MaterialTheme.colorScheme.surface
    }

    Surface(
        shape = RoundedCornerShape(16.dp),
        color = container,
        border = border,
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .clickable(onClick = onClick),
    ) {
        Row(
            Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(emoji, fontSize = 22.sp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
                if (subtitle != null) {
                    Text(
                        subtitle,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            if (selected) {
                Icon(
                    painterResource(R.drawable.ic_check),
                    contentDescription = "Selected",
                    tint = MaterialTheme.colorScheme.primary,
                )
            }
        }
    }
}
